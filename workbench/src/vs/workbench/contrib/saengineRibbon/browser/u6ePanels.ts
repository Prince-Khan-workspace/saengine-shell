/*---------------------------------------------------------------------------------------------
 *  Copyright (c) SAEngine contributors. All rights reserved.
 *  Licensed under the AGPL-3.0-only license. See LICENSE in the repository root for license information.
 *--------------------------------------------------------------------------------------------*/

import { Codicon } from '../../../../base/common/codicons.js';
import { localize, localize2 } from '../../../../nls.js';
import { Action2, registerAction2 } from '../../../../platform/actions/common/actions.js';
import { ContextKeyExpr } from '../../../../platform/contextkey/common/contextkey.js';
import type { EngineMethod } from '../../../../platform/saengine/common/femSolver.js';
import { ServicesAccessor } from '../../../../platform/instantiation/common/instantiation.js';
import { IEditorService } from '../../../services/editor/common/editorService.js';
import { openEngineDataPanel } from '../../saengineProject/browser/engineDataPanelInput.js';
import { DataPanelRow, IEngineDataPanelDescriptor, IDataPanelResult, IDataPanelTable, registerEngineDataPanel } from '../../saengineProject/browser/engineDataPanelRegistry.js';

const category = localize2('saengine.category', "SAEngine");
const projectOpen = ContextKeyExpr.has('saengineProjectOpen');

type U6ePanelPart = 'fem' | 'bim3d' | 'architecture' | 'documents' | 'studies' | 'output';

export interface IU6ePanelDefinition {
	readonly id: string;
	readonly method: EngineMethod;
	readonly part: U6ePanelPart;
	readonly title: string;
	readonly autoRun?: boolean;
}

interface IJsonBag {
	readonly [key: string]: unknown;
}

function isBag(value: unknown): value is IJsonBag {
	return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function asBag(value: unknown): IJsonBag {
	return isBag(value) ? value : {};
}

function asArray(value: unknown): readonly unknown[] {
	return Array.isArray(value) ? value : [];
}

function formatValue(value: unknown): string {
	if (value === null || value === undefined || value === '') {
		return localize('u6e.panel.emptyValue', "–");
	}
	if (typeof value === 'boolean') {
		return value ? localize('u6e.panel.yes', "Yes") : localize('u6e.panel.no', "No");
	}
	if (typeof value === 'number') {
		if (!Number.isFinite(value)) {
			return localize('u6e.panel.emptyValue', "–");
		}
		return Number.isInteger(value) ? String(value) : String(Number(value.toFixed(3)));
	}
	if (typeof value === 'string') {
		return value;
	}
	if (Array.isArray(value)) {
		return value.map(formatValue).join(', ');
	}
	if (isBag(value)) {
		return Object.entries(value).map(([key, item]) => `${key}: ${formatValue(item)}`).join('; ');
	}
	return String(value);
}

function humanizeKey(value: string): string {
	return value
		.replace(/([a-z0-9])([A-Z])/g, '$1 $2')
		.replace(/[_-]+/g, ' ')
		.replace(/\b\w/g, first => first.toLocaleUpperCase());
}

function makeTable(key: string, values: readonly unknown[]): IDataPanelTable | undefined {
	if (!values.length) {
		return undefined;
	}

	const rows: DataPanelRow[] = values.map((value, index) => {
		const row: { [key: string]: string } = {};
		if (isBag(value)) {
			for (const [field, item] of Object.entries(value)) {
				row[field] = formatValue(item);
			}
		}
		if (!Object.keys(row).length) {
			row.item = String(index + 1);
			row.value = formatValue(value);
		}
		return row;
	});

	const keys = [...new Set(rows.flatMap(row => Object.keys(row)))];
	return {
		id: key,
		title: localize('u6e.panel.tableTitle', "{0}", humanizeKey(key)),
		columns: keys.map(column => ({
			key: column,
			title: localize('u6e.panel.columnTitle', "{0}", humanizeKey(column)),
		})),
		rows,
		emptyMessage: localize('u6e.panel.noRows', "No rows are available."),
	};
}

function panelResult(raw: IJsonBag): IDataPanelResult {
	const notes = asArray(raw.notes).filter((note): note is string => typeof note === 'string');
	if (raw.unavailable === true) {
		const shown = notes.length ? notes : [localize('u6e.panel.unavailable', "This feature is currently unavailable.")];
		return {
			metrics: [{ label: localize('u6e.panel.status', "Status"), value: localize('u6e.panel.notInPack', "Not in the active code pack"), tone: 'warn' }],
			tables: [notesTable(shown)],
			notes: shown,
		};
	}

	const summary = asBag(raw.summary);
	const metrics = Object.entries(summary).map(([key, value]) => ({
		label: localize('u6e.panel.metricLabel', "{0}", humanizeKey(key)),
		value: formatValue(value),
	}));
	const tables: IDataPanelTable[] = [];
	const details: DataPanelRow[] = [];
	for (const [key, value] of Object.entries(raw)) {
		if (key === 'summary' || key === 'notes' || key === 'unavailable') {
			continue;
		}
		if (Array.isArray(value)) {
			const table = makeTable(key, value);
			if (table) {
				tables.push(table);
			}
		} else if (isBag(value)) {
			for (const [field, item] of Object.entries(value)) {
				details.push({
					field: localize('u6e.panel.columnTitle', "{0}", humanizeKey(`${key}.${field}`)),
					value: formatValue(item),
				});
			}
		} else {
			details.push({
				field: localize('u6e.panel.columnTitle', "{0}", humanizeKey(key)),
				value: formatValue(value),
			});
		}
	}
	if (details.length) {
		tables.unshift({
			id: 'details',
			title: localize('u6e.panel.detailsTitle', "Details"),
			columns: [
				{ key: 'field', title: localize('u6e.panel.fieldTitle', "Field") },
				{ key: 'value', title: localize('u6e.panel.valueTitle', "Value") },
			],
			rows: details,
		});
	}
	if (notes.length) {
		// The panel shows only metrics and tables: the engine's notes get their own table.
		tables.push(notesTable(notes));
	}
	return { metrics, tables, notes };
}

function notesTable(notes: readonly string[]): IDataPanelTable {
	return {
		id: 'notes',
		title: localize('u6e.panel.notesTitle', "Notes"),
		columns: [{ key: 'note', title: localize('u6e.panel.noteTitle', "Note") }],
		rows: notes.map(note => ({ note })),
	};
}

function registerU6ePanel(definition: IU6ePanelDefinition): void {
	const id = `saengine.u6e.${definition.id}`;
	const descriptor: IEngineDataPanelDescriptor = {
		id,
		title: definition.title,
		part: definition.part,
		icon: Codicon.table,
		autoRun: definition.autoRun,
		help: localize('u6e.panel.help', "Runs {0} for the current project.", definition.title),
		run: async context => {
			const raw = asBag(await context.engineRequest(definition.method, { projectRoot: context.project!.root.fsPath }));
			return panelResult(raw);
		},
	};

	registerEngineDataPanel(descriptor);
	registerAction2(class extends Action2 {
		constructor() {
			super({
				id,
				title: { value: definition.title, original: definition.title },
				category,
				icon: Codicon.table,
				f1: true,
				precondition: projectOpen,
			});
		}

		override run(accessor: ServicesAccessor): Promise<unknown> {
			return openEngineDataPanel(accessor.get(IEditorService), id);
		}
	});
}

/** Registers these panels, each with the command that opens it (`saengine.u6e.<id>`). */
export function registerU6ePanels(panels: readonly IU6ePanelDefinition[]): void {
	for (const panel of panels) {
		registerU6ePanel(panel);
	}
}
