/*---------------------------------------------------------------------------------------------
 *  Copyright (c) SAEngine contributors. All rights reserved.
 *  Licensed under the AGPL-3.0-only license. See LICENSE in the repository root for license information.
 *--------------------------------------------------------------------------------------------*/

/*
 * Ids that the shared project screens and the pages of single programs both name.
 */

/** The UI command that opens the New Project wizard: the one way to start a project. */
export const NEW_PROJECT_COMMAND = 'saengine.project.new';

/** Only in a separate program: `(id)` -> where the suite's program is, or undefined. */
export const FIND_PROGRAM_COMMAND = 'saengine.suite.find';
/** Only in a separate program: `(id, part?)` opens the project there, or the program's page when it is not installed. */
export const OPEN_PROGRAM_COMMAND = 'saengine.suite.open';
/** Only in a program that may change the design code: asks for it and writes it into the settings. */
export const CHOOSE_CODE_PACK_COMMAND = 'saengine.project.chooseCodePack';

/** The UI command (start page, ≡ File menu): `{path, destParent, name, open}`; any left out is asked. */
export const IMPORT_STRUCTURAL_UI_COMMAND = 'saengine.project.importStructural';

/** `{ path, author? }` -> `{ ok, problems }`: may the archive be opened as a full template (backend). */
export const CODES_CHECK_TEMPLATE_COMMAND = 'saengine.codes.checkTemplate';

/** The global opt-in to online hazard lookups (application scope: a project's settings cannot turn it on). */
export const ALLOW_HAZARD_LOOKUP_SETTING = 'saengine.hazard.allowOnlineLookups';
/** The pack's services and the exact request each would send (no network). */
export const HAZARD_OFFERS_COMMAND = 'saengine.hazard.offers';
/** Sends the request the engineer confirmed (refused by the backend without `consent`). */
export const HAZARD_LOOKUP_COMMAND = 'saengine.hazard.lookup';
