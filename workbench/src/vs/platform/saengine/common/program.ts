/*---------------------------------------------------------------------------------------------
 *  Copyright (c) SAEngine contributors. All rights reserved.
 *  Licensed under the AGPL-3.0-only license. See LICENSE in the repository root for license information.
 *--------------------------------------------------------------------------------------------*/

import product from '../../product/common/product.js';

/*
 * Which program of the suite this build is (product.json's `saengineProgram`), and which parts of a
 * project it may change. A build without that key is SAEngine itself, which has every part.
 */

export interface ISaengineProgram {
	/** The id in {@link SUITE_PROGRAMS}. */
	readonly id: string;
	/** What it calls itself, also to the other programs that have the project open. */
	readonly name: string;
	/** The ids of the project parts it owns: the others it only reads. */
	readonly parts: readonly string[];
	/** The part a project opens on. */
	readonly homePart: string;
	/** Single values of other parts it may change all the same: part id -> paths ("site.location"). */
	readonly mayEdit?: { readonly [part: string]: readonly string[] };
}

export function programOf(product: object): ISaengineProgram | undefined {
	return (product as { readonly saengineProgram?: ISaengineProgram }).saengineProgram;
}

/** The program this build is; undefined for SAEngine itself. */
export const thisProgram: ISaengineProgram | undefined = programOf(product);

/** No program (null where undefined already means this build's): SAEngine itself. */
export function ownsPart(program: ISaengineProgram | null | undefined, part: string): boolean {
	return !program || program.parts.includes(part);
}

/** The paths of `part` that `program` may change although it does not own the part. */
export function editableValues(program: ISaengineProgram | undefined, part: string): readonly string[] {
	return program?.mayEdit?.[part] ?? [];
}

/** Whether `program` may change these values of `part`. */
export function mayChange(program: ISaengineProgram | undefined, part: string, paths: readonly string[]): boolean {
	const allowed = editableValues(program, part);
	return ownsPart(program, part) || paths.every(path => allowed.some(value => path === value || path.startsWith(`${value}.`)));
}

/**
 * Whether `program` lists `part` as its work: a part it owns, or its home part when it changes only
 * branches of that (SAEngine HVAC in 07 MEP).
 */
export function showsPart(program: ISaengineProgram | null | undefined, part: string): boolean {
	return ownsPart(program, part) || program?.homePart === part;
}

/** The branches of `part` a program works on that lists the part without owning it; undefined for the whole part. */
export function partBranches(program: ISaengineProgram | null | undefined, part: string): readonly string[] | undefined {
	return program && !ownsPart(program, part) && showsPart(program, part) ? editableValues(program, part).filter(path => !path.includes('.')) : undefined;
}

type JsonObject = { readonly [key: string]: unknown };

function isObject(value: unknown): value is JsonObject {
	return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function sameValue(a: unknown, b: unknown): boolean {
	if (Array.isArray(a) && Array.isArray(b)) {
		return a.length === b.length && a.every((value, index) => sameValue(value, b[index]));
	}
	if (isObject(a) && isObject(b)) {
		const keys = Object.keys(a);
		return keys.length === Object.keys(b).length && keys.every(key => Object.hasOwn(b, key) && sameValue(a[key], b[key]));
	}
	return a === b;
}

/**
 * The values that differ between two JSON texts, apart from those at the `allowed` paths; undefined
 * when either is not a JSON object, so that nothing can be said of it. Formatting does not count.
 */
export function otherChanges(before: string, after: string, allowed: readonly string[]): string[] | undefined {
	let from: unknown;
	let to: unknown;
	try {
		from = JSON.parse(before);
		to = JSON.parse(after);
	} catch {
		return undefined;
	}
	if (!isObject(from) || !isObject(to)) {
		return undefined;
	}
	const paths = allowed.map(path => path.split('.'));
	const found: string[] = [];
	const compare = (a: JsonObject, b: JsonObject, at: readonly string[]) => {
		for (const key of new Set([...Object.keys(a), ...Object.keys(b)])) {
			const path = [...at, key];
			const below = paths.filter(p => path.every((name, index) => p[index] === name));
			if (below.some(p => p.length === path.length)) {
				continue;
			}
			const x = Object.hasOwn(a, key) ? a[key] : undefined;
			const y = Object.hasOwn(b, key) ? b[key] : undefined;
			// The object around an allowed value may come and go with it.
			if (below.length && (isObject(x) || x === undefined) && (isObject(y) || y === undefined)) {
				compare(x ?? {}, y ?? {}, path);
			} else if (!sameValue(x, y)) {
				found.push(path.join('.'));
			}
		}
	};
	compare(from, to, []);
	return found;
}

/**
 * The object `current` with the values at the top-level `branches` taken from `next`: what a program
 * that works on those branches alone writes. `current` itself when they are the same.
 */
export function takeBranches(current: JsonObject, next: JsonObject, branches: readonly string[]): JsonObject {
	if (branches.every(key => sameValue(current[key], next[key]))) {
		return current;
	}
	const taken: { [key: string]: unknown } = { ...current };
	for (const key of branches) {
		if (Object.hasOwn(next, key)) {
			taken[key] = next[key];
		} else {
			delete taken[key];
		}
	}
	return taken;
}

/**
 * {@link otherChanges} for a file that only holds its part's name so far: what `after` sets besides
 * the schema, the `allowed` paths and empty values.
 */
export function otherFirstValues(after: string, allowed: readonly string[]): string[] | undefined {
	let to: unknown;
	try {
		to = JSON.parse(after);
	} catch {
		return undefined;
	}
	if (!isObject(to)) {
		return undefined;
	}
	const empty = (value: unknown) => Array.isArray(value) ? !value.length : isObject(value) && !Object.keys(value).length;
	const filled = Object.fromEntries(Object.entries(to).filter(([key, value]) => key !== 'schema' && !empty(value)));
	return otherChanges('{}', JSON.stringify(filled), allowed);
}

/** A program of the suite: `SAEngine <name>`, for the project parts `parts` (those of the Hub's list). */
export interface ISuiteProgram {
	readonly id: string;
	readonly name: string;
	readonly parts: readonly string[];
}

export const HUB_PROGRAM = 'hub';

export const SUITE_PROGRAMS: readonly ISuiteProgram[] = [
	{ id: HUB_PROGRAM, name: 'SAEngine Hub', parts: [] },
	{ id: 'soil', name: 'SAEngine Soil', parts: ['soil'] },
	{ id: 'codes', name: 'SAEngine Codes', parts: ['settings'] },
	{ id: 'libraries', name: 'SAEngine Libraries', parts: ['materials', 'objects'] },
	{ id: 'floorplan', name: 'SAEngine Floor Plan', parts: ['floorPlan', 'structure'] },
	{ id: 'bim', name: 'SAEngine 3D BIM', parts: ['bim'] },
	{ id: 'coordination', name: 'SAEngine Coordination', parts: ['mep'] },
	// These share 07 MEP: each changes its own branch of mep.json, which Coordination owns.
	{ id: 'plumbing', name: 'SAEngine Plumbing', parts: [] },
	{ id: 'hvac', name: 'SAEngine HVAC', parts: [] },
	{ id: 'electrical', name: 'SAEngine Electrical', parts: [] },
	{ id: 'fire', name: 'SAEngine Fire', parts: [] },
	{ id: 'fem', name: 'SAEngine FEM', parts: ['fem'] },
	{ id: 'substructure', name: 'SAEngine Substructure', parts: ['substructure'] },
	{ id: 'boq', name: 'SAEngine BOQ', parts: ['boq'] },
	{ id: 'drawings', name: 'SAEngine Drawings', parts: ['exports'] },
];

/** The program that owns `part`. */
export function programOfPart(part: string): ISuiteProgram | undefined {
	return SUITE_PROGRAMS.find(p => p.parts.includes(part));
}

/** Where a program is published. */
export function programPage(program: ISuiteProgram): string {
	return `https://github.com/Prince-Khan-workspace/saengine-${program.id}`;
}
