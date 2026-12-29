/*---------------------------------------------------------------------------------------------
 *  Copyright (c) SAEngine contributors. All rights reserved.
 *  Licensed under the AGPL-3.0-only license. See LICENSE in the repository root for license information.
 *--------------------------------------------------------------------------------------------*/

/*
 * The backend commands on the project's site that more than one program calls, with what they take
 * and answer (`saengine.gis.site`, `saengine.geo.plot`); absent without a backend.
 */

export const SOIL_LOCATION_COMMAND = 'saengine.soil.location';
/** The plot and its buildable envelope in project mm, and the floor plan's members outside them. */
export const SOIL_PLOT_CHECK_COMMAND = 'saengine.soil.plotCheck';

/** `saengine.soil.location`: where the site, the boreholes and the building are on the earth. */
export interface ISoilLocationRequest {
	readonly soilText: string;
	/** `06 BIM/bim.json`, for the building's outline. */
	readonly bimText?: string;
	/** `02 Project Settings/project-settings.json`, for the BNBC location in use. */
	readonly settingsText?: string;
}

export interface ILatLon {
	readonly lat: number;
	readonly lon: number;
}

/** Bangladesh Transverse Mercator (EPSG:9678) [m]. */
export interface IBtm {
	readonly easting: number;
	readonly northing: number;
}

/** How a borehole's position is given (`Borehole.position`); inferred from its fields when absent. */
export type BoreholePosition = 'project' | 'wgs84' | 'btm';

/** The BNBC values of the nearest listed towns (BNBC 2020 Table 6.2.15 Z, Table 6.2.8 V). */
export interface ISoilLocationSuggestion {
	readonly town: string;
	readonly distanceKm: number;
	readonly zone?: number | null;
	readonly Z?: number | null;
	readonly windSpeed?: number | null;
	/** The town the wind speed is from, when another town lists it nearer. */
	readonly windTown?: string | null;
	readonly windDistanceKm?: number | null;
	/** The town's id in the project settings' locations, when it is one of them. */
	readonly settingsLocation?: string | null;
	readonly source?: string;
	readonly note?: string;
	/** What the project settings use now. */
	readonly current?: { readonly location?: string; readonly zone?: number | null; readonly Z?: number | null; readonly windSpeed?: number | null } | null;
	/** Whether the settings' values differ from the suggestion. */
	readonly differs?: boolean;
}

export interface ISoilLocationResult {
	readonly site?: (ILatLon & {
		readonly x?: number;
		readonly y?: number;
		readonly rotation?: number;
		readonly address?: string | null;
		/** Whether the project grid is placed (the site has its own lat/lon). */
		readonly georeferenced?: boolean;
		readonly btm?: IBtm | null;
	}) | null;
	/** Every borehole with both positions where known. */
	readonly boreholes?: readonly {
		readonly id: string;
		readonly position?: BoreholePosition;
		readonly x?: number | null;
		readonly y?: number | null;
		readonly lat?: number | null;
		readonly lon?: number | null;
		readonly btm?: IBtm | null;
	}[];
	/** The building's outline as a closed ring of [lon, lat]. */
	readonly outline?: readonly (readonly number[])[] | null;
	/** The same in project coordinates [mm], an open ring of [x, y]. */
	readonly outlineProject?: readonly (readonly number[])[] | null;
	readonly outlineSource?: string;
	/** The plot as `saengine.geo.plot.describe` measures it; null without one. */
	readonly plot?: ISitePlot | null;
	/** The plot's planning compliance; null until the plot has a planning entry. */
	readonly planning?: IPlanningCheck | null;
	readonly suggestion?: ISoilLocationSuggestion | null;
	readonly problems?: readonly string[];
}

/** One side of the plot: corner `index` to the next. */
export interface IPlotSide {
	readonly index: number;
	/** [mm] */
	readonly length: number;
	/** Of the side, from its corner to the next, clockwise from true north [°]. */
	readonly bearing: number;
	/** The direction the side faces (outwards) [°], and as a compass point ("SW"). */
	readonly faces: number;
	readonly facing: string;
	readonly kind: 'front' | 'rear' | 'side' | null;
	/** [mm] */
	readonly setback: number;
}

/** The grid frame of the plot: turned along the road side, its origin at the envelope's lower-left corner. */
export interface IPlotFit {
	/** How far the grid turns clockwise [°], and the grid bearing it then has. */
	readonly turn: number;
	readonly rotation: number;
	/** The largest rectangle in the envelope, in that frame [mm]. */
	readonly width: number;
	readonly depth: number;
	/** The plot and the envelope in that frame [mm]. */
	readonly plot: readonly (readonly number[])[];
	readonly envelope: readonly (readonly number[])[];
}

export interface ISitePlot {
	/** `wgs84`: the site boundary is the plot; `project`: its corners in the project grid. */
	readonly given?: 'wgs84' | 'project';
	/** Corners in project mm (open ring); null when the site has no position for a lat/lon boundary. */
	readonly ring?: readonly (readonly number[])[] | null;
	/** Closed [lon, lat] ring; null without a site point. */
	readonly lonlat?: readonly (readonly number[])[] | null;
	/** [m²], and in katha (720 sq ft) and decimal (435.6 sq ft). */
	readonly area?: number;
	readonly katha?: number;
	readonly decimal?: number;
	/** [mm] */
	readonly perimeter?: number;
	readonly sides?: readonly IPlotSide[];
	readonly road?: number | null;
	/** The buildable envelope in project mm (open ring), and as a closed [lon, lat] ring. */
	readonly envelope?: readonly (readonly number[])[] | null;
	readonly envelopeLonlat?: readonly (readonly number[])[] | null;
	/** [m²] */
	readonly envelopeArea?: number | null;
	readonly fit?: IPlotFit | null;
	readonly problems?: readonly string[];
}

/** `saengine.soil.plotCheck`: the floor plan against the soil report's plot. */
export interface IPlotCheckRequest {
	readonly soilText: string;
	readonly floorPlanText: string;
	readonly objectsText?: string;
}

export interface IPlotWarning {
	/** The story whose plan shows the member. */
	readonly story: string;
	readonly group: 'column' | 'wall' | 'beam' | 'slab';
	readonly id: string;
	/** `outside`: outside the plot; `setback`: inside the setback of `side`. */
	readonly kind: 'outside' | 'setback';
	/** How far [mm]. */
	readonly amount: number;
	readonly side: 'front' | 'rear' | 'side' | null;
	readonly message: string;
}

export interface IPlotCheckResult {
	/** The plot and the envelope in project mm (open rings), null without them. */
	readonly plot?: readonly (readonly number[])[] | null;
	readonly envelope?: readonly (readonly number[])[] | null;
	readonly warnings?: readonly IPlotWarning[];
	readonly problems?: readonly string[];
}

/** A planning check (`saengine.geo.planning.check`). */
export interface IPlanningCheck {
	readonly authority?: string;
	readonly source?: string;
	readonly use?: string;
	readonly useName?: string;
	readonly uses?: readonly { readonly id: string; readonly name: string }[];
	/** The rules applied: the authority's, or the building code's only. */
	readonly rules?: 'authority' | 'code';
	/** The building code whose own site rules apply (the code pack's name for them). */
	readonly codeName?: string | null;
	/** The overhead line classes of the code pack. */
	readonly lineClasses?: readonly { readonly id: string; readonly label: string }[];
	/** The construction type of the project settings. */
	readonly constructionType?: string | null;
	/** The building code's height limit by road width and construction type. */
	readonly heightLimit?: { readonly storeys: number; readonly height: number; readonly basis: number; readonly column: string; readonly rule: string } | null;
	/** The row of the building code's open space table (rules: code). */
	readonly setbacksRow?: string | null;
	/** [m²] */
	readonly plotArea?: number;
	readonly katha?: number;
	/** The plot-size row of the tables. */
	readonly band?: string;
	/** [m] */
	readonly road?: number | null;
	readonly height?: number | null;
	readonly storeys?: number | null;
	readonly permitted?: {
		readonly allowed: boolean;
		/** null: not restricted. */
		readonly far: number | null;
		readonly farText?: string;
		readonly mgc: number;
		readonly rule: string;
		readonly row: string | null;
	};
	readonly setbacks?: {
		readonly required: { readonly front: number; readonly rear: number; readonly side: number };
		readonly provided: { readonly front: number; readonly rear: number; readonly side: number };
		readonly rule: string;
	};
	readonly areas?: {
		readonly groundCoverage: number | null;
		readonly grossFloorArea: number | null;
		readonly excluded: number;
		readonly parking?: number;
		readonly unpaved?: number | null;
		readonly farArea: number | null;
		readonly openSpace: number | null;
		readonly storeys: readonly { readonly name: string; readonly area: number; readonly elevation: number; readonly height: number | null }[];
	};
	/** [m²]; floorArea null: not restricted. */
	readonly limits?: { readonly mgcArea: number; readonly floorArea: number | null; readonly openSpace: number };
	/** advisory: a building code rule the authority's rules replace; it never fails the plot. */
	readonly checks?: readonly { readonly label: string; readonly provided: number; readonly limit: number | null; readonly sense: string; readonly unit: string; readonly ok: boolean; readonly rule: string; readonly advisory?: boolean }[];
	readonly ok?: boolean;
	readonly notes?: readonly string[];
	readonly problems?: readonly string[];
}
