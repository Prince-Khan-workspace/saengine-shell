/*---------------------------------------------------------------------------------------------
 *  Copyright (c) SAEngine contributors. All rights reserved.
 *  Licensed under the AGPL-3.0-only license. See LICENSE in the repository root for license information.
 *--------------------------------------------------------------------------------------------*/

/** What the MEP editor shows: the coordination of the services with the structure, or one discipline's set-up. */
export type MepDiscipline = 'coordination' | 'plumbing' | 'hvac' | 'electrical' | 'fire';

/**
 * The disciplines of the programs in this build: each program's contribution adds its own, and the
 * MEP editor shows no others.
 */
export const registeredMepDisciplines = new Set<MepDiscipline>();
