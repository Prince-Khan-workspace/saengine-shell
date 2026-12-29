/*---------------------------------------------------------------------------------------------
 *  Copyright (c) SAEngine contributors. All rights reserved.
 *  Licensed under the AGPL-3.0-only license. See LICENSE in the repository root for license information.
 *--------------------------------------------------------------------------------------------*/

import { IntervalTimer } from '../../../../base/common/async.js';
import { Disposable, MutableDisposable } from '../../../../base/common/lifecycle.js';
import { localize } from '../../../../nls.js';
import { ICommandService } from '../../../../platform/commands/common/commands.js';
import { IInstantiationService } from '../../../../platform/instantiation/common/instantiation.js';
import { INotificationService, Severity } from '../../../../platform/notification/common/notification.js';
import { IEngineBusy, IEngineJob, IFemSolverService } from '../../../../platform/saengine/common/femSolver.js';
import { IWorkbenchContribution, registerWorkbenchContribution2, WorkbenchPhase } from '../../../common/contributions.js';
import { IStatusbarEntryAccessor, IStatusbarService, StatusbarAlignment } from '../../../services/statusbar/browser/statusbar.js';
import { RESTART_ENGINE_COMMAND_ID, resolvePython } from './pythonRuntime.js';

/** After this long on one request the status bar says the engine is busy (N-G3). */
const ENGINE_BUSY_STATUS_MS = 10_000;
/** How often the watchdog asks a busy engine what it is doing. */
const ENGINE_JOBS_POLL_MS = 5_000;
/** How long the engine has to answer that question. */
const ENGINE_JOBS_TIMEOUT_MS = 4_000;
/** After this long without an answer while busy, it offers Restart Engine. */
const ENGINE_UNRESPONSIVE_MS = 90_000;

/**
 * The engine watchdog (N-G3 of usability walk 2, B10-21 of walk 3): a backend request that takes
 * long shows "Engine working 12 s: design checks" in the status bar, with what each request is
 * doing (`saengine/jobs`, answered by the engine's own thread while workers compute). An engine
 * that is working is not hung: Restart Engine is offered only when it has not answered for
 * {@link ENGINE_UNRESPONSIVE_MS} (the status entry's click restarts it at any time).
 */
class EngineWatchdog extends Disposable implements IWorkbenchContribution {

	static readonly ID = 'workbench.contrib.saengine.engineWatchdog';

	private busy: IEngineBusy = { pending: 0 };
	private readonly ticker = this._register(new IntervalTimer());
	private readonly entry = this._register(new MutableDisposable<IStatusbarEntryAccessor>());
	/** The busy period a restart was already offered for (by the oldest request's start). */
	private offeredFor: number | undefined;
	/** What the engine said it works on last, and when it last answered [ms since the epoch]. */
	private jobs: readonly IEngineJob[] | undefined;
	private answered: number | undefined;
	private polling = false;
	private lastPoll = 0;
	private python: string | undefined;

	constructor(
		@IFemSolverService private readonly solverService: IFemSolverService,
		@IInstantiationService private readonly instantiationService: IInstantiationService,
		@IStatusbarService private readonly statusbarService: IStatusbarService,
		@INotificationService private readonly notificationService: INotificationService,
		@ICommandService private readonly commandService: ICommandService,
	) {
		super();
		this._register(solverService.onDidChangeBusy(busy => {
			this.busy = busy;
			if (busy.since === undefined) {
				this.ticker.cancel();
				this.entry.clear();
				this.jobs = this.answered = undefined;
			} else {
				this.ticker.cancelAndSet(() => this.update(), 1000);
			}
			this.update();
		}));
	}

	private update(): void {
		const since = this.busy.since;
		const elapsed = since === undefined ? 0 : Date.now() - since;
		if (since === undefined || elapsed < ENGINE_BUSY_STATUS_MS) {
			this.entry.clear();
			return;
		}
		this.poll(since);
		const seconds = Math.round(elapsed / 1000);
		const oldest = this.jobs?.[0];
		const doing = oldest?.note ?? describeEngineMethod(oldest?.method ?? this.busy.method);
		const text = localize('engineBusy.working', "Engine working {0}: {1}", formatSeconds(seconds), doing);
		const silent = this.answered === undefined ? elapsed : Date.now() - this.answered;
		const lines = (this.jobs ?? []).map(job => localize('engineBusy.job', "{0}, {1}: {2}", describeEngineMethod(job.method), formatSeconds(Math.round(job.seconds)), job.note ?? localize('engineBusy.noNote', "working")));
		const tooltip = [
			silent >= ENGINE_JOBS_POLL_MS * 3
				? localize('engineBusy.notAnswering', "The engine has not answered for {0} s.", Math.round(silent / 1000))
				: localize('engineBusy.answering', "The engine is working and answering; long design checks take minutes on a large building."),
			...lines,
			localize('engineBusy.clickRestart', "Click to restart the engine: its requests are stopped and the next one starts a new engine."),
		].join('\n');
		const entry = { name: localize('engineBusy.name', "Engine busy"), text: `$(loading~spin) ${text}`, ariaLabel: text, tooltip, command: RESTART_ENGINE_COMMAND_ID, kind: 'standard' as const };
		if (this.entry.value) {
			this.entry.value.update(entry);
		} else {
			this.entry.value = this.statusbarService.addEntry(entry, 'saengine.engineBusy', StatusbarAlignment.LEFT, -101);
		}
		// A working engine is not hung (B10-21: a restart offered during a normal 40-minute run):
		// a restart is offered only when it stopped answering.
		if (silent >= ENGINE_UNRESPONSIVE_MS && this.offeredFor !== since) {
			this.offeredFor = since;
			this.notificationService.prompt(Severity.Warning, localize('engineBusy.unresponsive', "The engine has not answered for {0} s ({1}). If it stays so, restart it: its requests are stopped and the next one starts a new engine.", Math.round(silent / 1000), describeEngineMethod(this.busy.method)), [{
				label: localize('engineBusy.restart', "Restart Engine"),
				run: () => this.commandService.executeCommand(RESTART_ENGINE_COMMAND_ID),
			}], { sticky: false });
		}
	}

	/** Asks the engine what it works on, every few seconds while it is busy. */
	private poll(since: number): void {
		if (this.polling || Date.now() - this.lastPoll < ENGINE_JOBS_POLL_MS) {
			return;
		}
		this.polling = true;
		this.lastPoll = Date.now();
		this.python ??= this.instantiationService.invokeFunction(resolvePython);
		this.solverService.engineJobs(this.python, ENGINE_JOBS_TIMEOUT_MS).then(jobs => {
			if (jobs && this.busy.since === since) {
				this.jobs = jobs;
				this.answered = Date.now();
			}
		}, () => undefined).finally(() => this.polling = false);
	}
}

registerWorkbenchContribution2(EngineWatchdog.ID, EngineWatchdog, WorkbenchPhase.AfterRestored);

/** "2:05" from seconds. */
function formatSeconds(seconds: number): string {
	const minutes = Math.floor(seconds / 60);
	return minutes ? `${minutes}:${String(seconds % 60).padStart(2, '0')}` : localize('engineBusy.seconds', "{0} s", seconds);
}

/** What a backend method does, for the engine's status ("design/report" -> "design checks"). */
function describeEngineMethod(method: string | undefined): string {
	switch (method) {
		case 'design/report': return localize('engineBusy.method.report', "design checks");
		case 'design/required': return localize('engineBusy.method.required', "required steel");
		case 'design/proposal': return localize('engineBusy.method.proposal', "proposing bars");
		case 'fem/columnInteraction': return localize('engineBusy.method.interaction', "interaction diagrams");
		case 'report/build': return localize('engineBusy.method.buildReport', "printing the report");
		case 'drawings/generate': return localize('engineBusy.method.drawings', "drawings");
		case 'substructure/design': return localize('engineBusy.method.foundations', "foundation design");
		case 'fem/derive': return localize('engineBusy.method.derive', "deriving the analysis model");
		default: return method ?? localize('engineBusy.method.unknown', "a request");
	}
}
