/*---------------------------------------------------------------------------------------------
 *  Copyright (c) SAEngine contributors. All rights reserved.
 *  Licensed under the AGPL-3.0-only license. See LICENSE in the repository root for license information.
 *--------------------------------------------------------------------------------------------*/

import { localize } from '../../../../nls.js';
import { Extensions as ConfigurationExtensions, IConfigurationRegistry } from '../../../../platform/configuration/common/configurationRegistry.js';
import { Registry } from '../../../../platform/registry/common/platform.js';

/*
 * For a program of the suite that does not have the AI assistant (contrib/saengineAi): the chat and
 * its Sign In in the title bar would open a coding chat that nothing answers, so they are off.
 * The single app does not load this file.
 */
Registry.as<IConfigurationRegistry>(ConfigurationExtensions.Configuration).registerDefaultConfigurations([{
	overrides: { 'chat.disableAIFeatures': true },
	source: { id: 'saengine.noAssistant', displayName: localize('noAssistant', "SAEngine") },
}]);
