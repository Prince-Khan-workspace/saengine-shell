/*---------------------------------------------------------------------------------------------
 *  Copyright (c) SAEngine contributors. All rights reserved.
 *  Licensed under the AGPL-3.0-only license. See LICENSE in the repository root for license information.
 *--------------------------------------------------------------------------------------------*/

import { localize } from '../../../../nls.js';
import { activeDisplayUnits, convertText, displayUnit, IDisplayUnits, inputText, isConverted, kindOfUnit, parseQuantity, toDisplay } from '../../../services/saengineProject/common/displayUnits.js';

/*
 * The fields of the editors' tables and forms: what a field shows and accepts, in the display
 * units, for a value the file holds in SI (depths and lengths in mm). The soil, substructure and
 * MEP editors use them.
 */

export type SoilType = 'clay' | 'silt' | 'sand' | 'gravel' | 'organic' | 'fill' | 'rock';

export const SOIL_TYPES: readonly SoilType[] = ['clay', 'silt', 'sand', 'gravel', 'organic', 'fill', 'rock'];

export type FieldKind = 'depth' | 'length' | 'number' | 'integer' | 'text' | 'soilType';

/** A column of a data table or a row of the properties panel. */
export interface IFieldSpec {
	readonly key: string;
	readonly label: string;
	/** Unit shown to the engineer (depths in m though the file holds mm). */
	readonly unit?: string;
	readonly kind: FieldKind;
	readonly min?: number;
	readonly max?: number;
	/** Whether the value must be given. */
	readonly required?: boolean;
	readonly title?: string;
	/** Column width in the table [px]. */
	readonly width?: number;
	/** Decimals shown (4 when not given; depths and lengths in m: 3). */
	readonly decimals?: number;
}

/**
 * C13b: the SI unit a field's value is shown in when SAEngine converts it in US customary units: m
 * for depths and lengths (the file holds mm), else the field's own unit ("kPa", "kN/m³", "mm");
 * undefined in SI and for the units it does not convert (%, °, g).
 */
export function convertedUnit(spec: IFieldSpec, units: IDisplayUnits = activeDisplayUnits()): string | undefined {
	const si = spec.kind === 'depth' || spec.kind === 'length' ? 'm' : spec.unit && kindOfUnit(spec.unit) ? spec.unit : undefined;
	return si && isConverted(si, units) ? si : undefined;
}

/** The unit a field shows (C13b: in the display units): "ft" for a depth in US units, its own unit otherwise. */
export function fieldUnitLabel(spec: IFieldSpec): string | undefined {
	const si = convertedUnit(spec);
	// a unit SAEngine knows shows its own text in SI ("Δ°C", a change, shows "°C")
	return si ? displayUnit(si) : spec.unit && kindOfUnit(spec.unit) ? displayUnit(spec.unit) : spec.unit;
}

/**
 * C13b: a field's greyed placeholder in the display units: a leading number in the field's unit
 * (a depth's in m) when the field converts, the quantities of its words by convertText; as it is in SI.
 */
export function fieldPlaceholder(spec: IFieldSpec, text: string): string {
	const converted = convertedUnit(spec);
	const lead = converted ? /^(-?\d+(?:\.\d+)?)(?![\d.]*\s*(?:mm|m|kN|MPa|kPa)\b)/.exec(text) : null;
	return lead ? inputText(Number(lead[1]), converted!) + convertText(text.slice(lead[0].length)) : convertText(text);
}

/** The value an input shows for a stored value (depths and lengths in m; C13b: in the display units). */
export function formatField(spec: IFieldSpec, value: unknown): string {
	if (value === undefined || value === null || value === '') {
		return '';
	}
	const converted = convertedUnit(spec);
	if (converted && typeof value === 'number') {
		const si = spec.kind === 'depth' || spec.kind === 'length' ? value / 1000 : value;
		return formatNumber(toDisplay(si, converted), spec.kind === 'depth' || spec.kind === 'length' ? 3 : spec.decimals ?? 4);
	}
	if (spec.kind === 'depth' || spec.kind === 'length') {
		return typeof value === 'number' ? formatNumber(value / 1000, 3) : String(value);
	}
	return typeof value === 'number' ? formatNumber(value, spec.decimals ?? 4) : String(value);
}

/** A number without trailing zeros, at most `decimals` places. */
export function formatNumber(value: number, decimals = 2): string {
	if (!Number.isFinite(value)) {
		return '';
	}
	const fixed = value.toFixed(decimals);
	return fixed.includes('.') ? fixed.replace(/\.?0+$/, '') : fixed;
}

export interface IFieldValue {
	/** The value to store; undefined clears the field. */
	readonly value?: number | string;
	readonly error?: string;
}

/** Thousands grouped by commas: 1,200 and 12,000 (Western) or 1,20,000 (South Asian). */
const GROUPED = /^[+-]?(?:\d{1,3}(?:,\d{3})+|\d{1,2}(?:,\d{2})+,\d{3})(?:\.\d*)?$/;

/**
 * A typed number. Commas that group thousands (as Bangladeshi reports write "1,200 kPa") are
 * dropped; any other comma is refused rather than guessed as a decimal comma, so "1,200" can
 * never become 1.2.
 */
function parseNumber(text: string): number | 'comma' {
	if (!text.includes(',')) {
		return Number(text);
	}
	return GROUPED.test(text) ? Number(text.replace(/,/g, '')) : 'comma';
}

/** Reads what the engineer typed into a field: the value to store, or why it is not valid. */
export function parseField(spec: IFieldSpec, raw: string): IFieldValue {
	const text = raw.trim();
	if (!text) {
		return spec.required ? { error: localize('soil.v.required', "{0} is required.", spec.label) } : {};
	}
	if (spec.kind === 'text') {
		return { value: text };
	}
	if (spec.kind === 'soilType') {
		return SOIL_TYPES.includes(text as SoilType) ? { value: text } : { error: localize('soil.v.soilType', "Pick one of: {0}.", SOIL_TYPES.join(', ')) };
	}
	// C13b: in US customary units a number is typed in the display unit (or with a unit of its
	// own: "300 mm", `12'-6"`) and checked and stored in SI
	const converted = convertedUnit(spec);
	const number = converted ? parseQuantity(text, converted) ?? NaN : parseNumber(text);
	if (number === 'comma') {
		return { error: localize('soil.v.comma', "{0}: use a point for decimals (1.5); commas only group thousands (1,200).", spec.label) };
	}
	if (!Number.isFinite(number)) {
		return { error: localize('soil.v.number', "{0} must be a number.", spec.label) };
	}
	if (spec.kind === 'integer' && !Number.isInteger(number)) {
		return { error: localize('soil.v.integer', "{0} must be a whole number.", spec.label) };
	}
	const limit = (value: number) => converted ? inputText(value, converted) : value;
	const unit = fieldUnitLabel(spec);
	if (spec.min !== undefined && number < spec.min) {
		return { error: localize('soil.v.min', "{0} must be at least {1}{2}.", spec.label, limit(spec.min), unit ? ` ${unit}` : '') };
	}
	if (spec.max !== undefined && number > spec.max) {
		return { error: localize('soil.v.max', "{0} must be at most {1}{2}.", spec.label, limit(spec.max), unit ? ` ${unit}` : '') };
	}
	return { value: spec.kind === 'depth' || spec.kind === 'length' ? Math.round(number * 1000) : number };
}
