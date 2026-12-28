/*---------------------------------------------------------------------------------------------
 *  Copyright (c) SAEngine contributors. All rights reserved.
 *  Licensed under the AGPL-3.0-only license. See LICENSE in the repository root for license information.
 *--------------------------------------------------------------------------------------------*/

import * as cp from 'child_process';
import { promises as fs } from 'fs';
import * as net from 'net';
import { hostname } from 'os';
import { DeferredPromise, timeout } from '../../../base/common/async.js';
import { VSBuffer } from '../../../base/common/buffer.js';
import { Emitter, Event } from '../../../base/common/event.js';
import { Disposable, toDisposable } from '../../../base/common/lifecycle.js';
import { join } from '../../../base/common/path.js';
import { localize } from '../../../nls.js';
import { ILogService } from '../../log/common/log.js';
import { thisProgram } from '../common/program.js';
import { IProjectStoreService, IStoreChange, IStoreFile, PROJECT_STORE_FORMATS, StoreBase, StoreSaveResult } from '../common/projectStore.js';

/** The file the store service holds locked, with how it is reached (saengine/store/lock.py). */
const LOCK_FILE = 'project-store.saengine-tmp';

interface IStoreMessage {
	readonly id?: number;
	readonly event?: string;
	readonly result?: { readonly files?: readonly IStoreFile[] };
	readonly error?: { readonly code: string; readonly message: string };
	readonly files?: readonly IStoreFile[];
	readonly by?: string | null;
}

/** How long a store service may take to start [ms], and how long a failure to start one is remembered. */
export interface IStoreTimes {
	readonly start: number;
	readonly retry: number;
}

/** The connection of this program to the store service of one project, made again when it is lost. */
export class ProjectStoreConnection extends Disposable {

	private readonly _onDidChange = this._register(new Emitter<IStoreChange>());
	readonly onDidChange = this._onDidChange.event;

	private socket: Promise<net.Socket> | undefined;
	private readonly waiting = new Map<number, DeferredPromise<IStoreMessage | undefined>>();
	private ids = 0;
	private unavailableUntil = 0;
	/** The part files as last heard of; undefined until the store has answered once. */
	private files: Map<string, IStoreFile> | undefined;

	constructor(
		private readonly root: string,
		private readonly startService: () => Promise<void>,
		private readonly log: (message: string) => void,
		private readonly times: IStoreTimes = { start: 15_000, retry: 60_000 },
	) {
		super();
		this._register(this.onDidChange(change => {
			this.files = new Map([...(change.kind === 'opened' ? [] : this.files ?? []), ...change.files.map(f => [f.path, f] as const)]);
		}));
		this._register(toDisposable(() => this.socket?.then(s => s.destroy(), () => { })));
	}

	/** What a listener that joins now has missed: the store may have been open for long. */
	get opened(): IStoreChange | undefined {
		return this.files && { kind: 'opened', files: [...this.files.values()], by: null };
	}

	async save(path: string, content: VSBuffer, base: StoreBase): Promise<StoreSaveResult> {
		const text = content.toString();
		const data = VSBuffer.fromString(text).equals(content) ? { text } : { base64: Buffer.from(content.buffer).toString('base64') };
		// Asked again when the service ends under it: a save that did go through is then found done.
		for (let attempt = 0; attempt < 3; attempt++) {
			let socket: net.Socket;
			try {
				socket = await this.connect();
			} catch (error) {
				return { error: isStoreError(error) ? { code: error.code, message: error.message } : { code: 'unavailable', message: String(error) } };
			}
			const answer = await this.ask(socket, 'save', { changes: [{ path, base, ...data }] });
			if (answer?.error) {
				return { error: answer.error };
			}
			if (answer?.result?.files?.length) {
				return { file: answer.result.files[0] };
			}
		}
		return { error: { code: 'failed', message: localize('projectStore.unstable', "The project store does not stay open.") } };
	}

	/** The open connection; made, and the service started, when there is none. */
	connect(): Promise<net.Socket> {
		if (!this.socket) {
			const socket = this.socket = this.open();
			socket.catch(() => {
				if (this.socket === socket) {
					this.socket = undefined;
				}
			});
		}
		return this.socket;
	}

	private ask(socket: net.Socket, method: string, params: object): Promise<IStoreMessage | undefined> {
		const id = ++this.ids;
		const answer = new DeferredPromise<IStoreMessage | undefined>();
		if (socket.destroyed) {
			return Promise.resolve(undefined);
		}
		this.waiting.set(id, answer);
		socket.write(JSON.stringify({ id, method, params }) + '\n');
		return answer.p;
	}

	private async open(): Promise<net.Socket> {
		const end = Date.now() + this.times.start;
		let started = false;
		while (!this._store.isDisposed) {
			const socket = await this.reach();
			if (socket) {
				return socket;
			}
			if (!started) {
				if (Date.now() < this.unavailableUntil) {
					throw new StoreError('unavailable', localize('projectStore.unavailable', "The project store could not be started."));
				}
				started = true;
				try {
					await this.startService();
				} catch (error) {
					this.unavailableUntil = Date.now() + this.times.retry;
					throw error;
				}
			}
			if (Date.now() > end) {
				const holder = await this.holder();
				if (!holder) {
					this.unavailableUntil = Date.now() + this.times.retry;
					throw new StoreError('unavailable', localize('projectStore.unavailable', "The project store could not be started."));
				}
				throw new StoreError('in-use', holder.host && holder.host !== hostname()
					? localize('projectStore.otherComputer', "The project is open on {0}. Close it there to change it here.", holder.host)
					: localize('projectStore.noAnswer', "The project is being saved by another program that does not answer. Try again."));
			}
			await timeout(50);
		}
		throw new StoreError('failed', 'closed');
	}

	private async holder(): Promise<{ host?: string; port?: number; token?: string } | undefined> {
		try {
			const found = JSON.parse(await fs.readFile(join(this.root, LOCK_FILE), 'utf8'));
			return typeof found === 'object' && found ? found : undefined;
		} catch {
			return undefined;
		}
	}

	/** A connection to the service that is running, if one answers; throws when it refuses this program. */
	private async reach(): Promise<net.Socket | undefined> {
		const holder = await this.holder();
		if (!holder?.port || holder.host !== hostname()) {
			return undefined;
		}
		const welcome = new DeferredPromise<IStoreMessage | undefined>();
		const socket = net.connect({ host: '127.0.0.1', port: holder.port });
		socket.setNoDelay(true);
		let pending: Buffer[] = [];
		socket.on('data', data => {
			let from = 0;
			for (let at = data.indexOf(10); at !== -1; at = data.indexOf(10, from)) {
				const line = Buffer.concat([...pending, data.subarray(from, at)]).toString('utf8');
				pending = [];
				from = at + 1;
				let message: IStoreMessage;
				try {
					message = JSON.parse(line);
				} catch {
					socket.destroy();
					return;
				}
				if (!welcome.isSettled) {
					welcome.complete(message);
					if (message.result) {
						this._onDidChange.fire({ kind: 'opened', files: message.result.files ?? [], by: null });
					}
				} else {
					this.receive(message);
				}
			}
			if (from < data.length) {
				pending.push(data.subarray(from));
			}
		});
		socket.on('error', error => this.log(`[saengine store] ${error.message}`));
		socket.on('close', () => {
			welcome.complete(undefined);
			void this.lost(socket);
		});
		socket.write(JSON.stringify({ id: 0, method: 'hello', params: { protocol: 1, program: thisProgram?.name ?? 'SAEngine', formats: PROJECT_STORE_FORMATS, root: this.root, token: holder.token } }) + '\n');
		const patience = setTimeout(() => welcome.complete(undefined), 5000);
		const answer = await welcome.p;
		clearTimeout(patience);
		if (!answer?.result) {
			socket.destroy();
			if (answer?.error) {
				// Asking again gets the same refusal (`other-protocol`).
				throw new StoreError(answer.error.code, answer.error.message);
			}
			return undefined;
		}
		return socket;
	}

	private receive(message: IStoreMessage): void {
		if (message.event === 'changed') {
			this._onDidChange.fire({ kind: 'changed', files: message.files ?? [], by: message.by ?? null });
		} else if (message.id !== undefined) {
			this.waiting.get(message.id)?.complete(message);
			this.waiting.delete(message.id);
		}
	}

	/** The service has gone: another is started, so that this program keeps hearing of changes. */
	private async lost(socket: net.Socket): Promise<void> {
		const current = await this.socket?.catch(() => undefined);
		if (current !== socket) {
			return;
		}
		this.socket = undefined;
		for (const answer of this.waiting.values()) {
			answer.complete(undefined);
		}
		this.waiting.clear();
		if (!this._store.isDisposed) {
			this.connect().catch(error => this.log(`[saengine store] ${error}`));
		}
	}
}

class StoreError extends Error {
	constructor(readonly code: string, message: string) {
		super(message);
	}
}

function isStoreError(error: unknown): error is StoreError {
	return error instanceof StoreError;
}

export class ProjectStoreService extends Disposable implements IProjectStoreService {

	declare readonly _serviceBrand: undefined;

	/** The open projects: a connection, and how many windows listen to it. */
	private readonly projects = new Map<string, { readonly connection: ProjectStoreConnection; listeners: number }>();

	constructor(@ILogService private readonly logService: ILogService) {
		super();
		this._register(toDisposable(() => {
			for (const { connection } of this.projects.values()) {
				connection.dispose();
			}
		}));
	}

	onDynamicDidChangeProject({ python, root }: { readonly python: string; readonly root: string }): Event<IStoreChange> {
		// A window that closes stops listening, however it closes: the last one lets the project go.
		return (listener, thisArgs, disposables) => {
			const project = this.project(python, root);
			project.listeners++;
			const listening = project.connection.onDidChange(listener, thisArgs);
			if (project.connection.opened) {
				listener.call(thisArgs, project.connection.opened);
			}
			project.connection.connect().catch(error => this.logService.warn(`[saengine store] ${root}: ${error}`));
			let done = false;
			const result = toDisposable(() => {
				if (done) {
					return;
				}
				done = true;
				listening.dispose();
				if (--project.listeners === 0) {
					this.projects.delete(root);
					project.connection.dispose();
				}
			});
			if (Array.isArray(disposables)) {
				disposables.push(result);
			} else {
				disposables?.add(result);
			}
			return result;
		};
	}

	async save(python: string, root: string, path: string, content: VSBuffer, base: StoreBase, unlock?: boolean): Promise<StoreSaveResult> {
		if (unlock) {
			const file = join(root, path);
			await fs.stat(file).then(stat => fs.chmod(file, stat.mode | 0o200)).catch(error => this.logService.warn(`[saengine store] ${file}: ${error}`));
		}
		const project = this.project(python, root);
		project.listeners++;
		try {
			return await project.connection.save(path, content, base);
		} finally {
			if (--project.listeners === 0) {
				this.projects.delete(root);
				project.connection.dispose();
			}
		}
	}

	private project(python: string, root: string): { readonly connection: ProjectStoreConnection; listeners: number } {
		let project = this.projects.get(root);
		if (!project) {
			project = { connection: new ProjectStoreConnection(root, () => this.start(python, root), message => this.logService.info(message)), listeners: 0 };
			this.projects.set(root, project);
		}
		return project;
	}

	/** Starts the store service as a process of its own: it must not end with this program. */
	private start(python: string, root: string): Promise<void> {
		return new Promise((resolve, reject) => {
			this.logService.info(`[saengine store] starting: ${python} -m saengine.store ${root}`);
			const child = cp.spawn(python, ['-m', 'saengine.store', root, '--start'], { windowsHide: true, stdio: 'ignore' });
			child.on('error', reject);
			child.on('close', code => code === 0 ? resolve() : reject(new Error(`the project store ended with code ${code}`)));
		});
	}
}
