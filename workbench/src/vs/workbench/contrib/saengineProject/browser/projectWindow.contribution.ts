/*---------------------------------------------------------------------------------------------
 *  Copyright (c) SAEngine contributors. All rights reserved.
 *  Licensed under the AGPL-3.0-only license. See LICENSE in the repository root for license information.
 *--------------------------------------------------------------------------------------------*/

import { registerWorkbenchContribution2, WorkbenchPhase } from '../../../common/contributions.js';
import { ProjectWindowContribution } from './saengineNavigator.contribution.js';

/*
 * Loaded after the programs' screens: what New Project or an import opens in its new window comes
 * first, and the project window opens the model only when nothing is open yet.
 */

registerWorkbenchContribution2(ProjectWindowContribution.ID, ProjectWindowContribution, WorkbenchPhase.AfterRestored);
