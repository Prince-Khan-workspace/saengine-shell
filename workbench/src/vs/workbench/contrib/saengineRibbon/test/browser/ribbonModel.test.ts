/*---------------------------------------------------------------------------------------------
 *  Copyright (c) SAEngine contributors. All rights reserved.
 *  Licensed under the AGPL-3.0-only license. See LICENSE in the repository root for license information.
 *--------------------------------------------------------------------------------------------*/

import assert from 'assert';
import { Action, Separator, SubmenuAction } from '../../../../../base/common/actions.js';
import { Codicon } from '../../../../../base/common/codicons.js';
import { DisposableStore } from '../../../../../base/common/lifecycle.js';
import { ensureNoDisposablesAreLeakedInTestSuite } from '../../../../../base/test/common/utils.js';
import { ICommandAction } from '../../../../../platform/action/common/action.js';
import { isIMenuItem, isISubmenuItem, MenuId, MenuItemAction, MenuRegistry, SubmenuItemAction } from '../../../../../platform/actions/common/actions.js';
import { ICommandService } from '../../../../../platform/commands/common/commands.js';
import { ContextKeyExpression, ContextKeyValue, IContext, IContextKeyService } from '../../../../../platform/contextkey/common/contextkey.js';
import { ownsPart, thisProgram } from '../../../../../platform/saengine/common/program.js';
import { ActiveEditorContext } from '../../../../common/contextkeys.js';
import { stageCount } from '../../../../services/saengineProject/common/projectStages.js';
import '../../browser/ribbonActions.contribution.js';
import { CATALOG_TAB_SCOPES } from '../../browser/ribbonCatalog.generated.js';
import {
	collectControlCollapsedActions,
	controlVisibilitySignature,
	dedupeEditorFrameActions,
	hasVisibleControls,
	RibbonInlineRowControl,
	RibbonSegmentedModel,
	RibbonSelectModel,
	RibbonSliderModel,
	RibbonToggleModel,
} from '../../browser/ribbonControls.js';
import {
	buildRibbonGroups,
	computeCollapsedRibbonGroups,
	getRibbonCustomGroups,
	getRibbonGroupLabel,
	getRibbonGroupWhen,
	getRibbonItemHint,
	getVisibleRibbonTabs,
	isRibbonHidden,
	packRibbonColumns,
	parseRibbonGroup,
	registerRibbonCustomGroup,
	registerRibbonGroupLabel,
	registerRibbonItemHint,
	resolveActiveTabForEditor,
	resolveDataPanelPart,
	resolveCatalogPanel,
	resolveDataPanelSubView,
	resolveEditorToolbarTargetTab,
	RIBBON_TABS,
	RibbonMenus,
	RibbonTabId,
	SAENGINE_DATA_PANEL_PART_CONTEXT,
	SAENGINE_SUB_VIEW_CONTEXT,
	SAENGINE_EDITOR_IDS,
	SAENGINE_PROJECT_OPEN_CONTEXT,
} from '../../browser/ribbonRegistry.js';

const fakeContextKeyService = {
	contextMatchesRules: () => true,
} as unknown as IContextKeyService;

function contextFor(values: { readonly [key: string]: ContextKeyValue | undefined }): Pick<IContextKeyService, 'contextMatchesRules'> {
	const context: IContext = {
		getValue<T extends ContextKeyValue = ContextKeyValue>(key: string): T | undefined {
			return values[key] as T | undefined;
		},
	};
	return {
		contextMatchesRules: (rules: ContextKeyExpression | undefined) => !rules || rules.evaluate(context),
	};
}

/** The tabs in SAEngine itself, whichever program these tests run in. */
function visibleTabsOfSaengine(contextKeyService: Pick<IContextKeyService, 'contextMatchesRules'>) {
	return getVisibleRibbonTabs(contextKeyService, RIBBON_TABS, null);
}

const fakeCommandService = {
	executeCommand: async () => undefined,
} as unknown as ICommandService;

function makeMenuAction(id: string, title: string, enabled = true): MenuItemAction {
	const item: ICommandAction = { id, title };
	const action = new MenuItemAction(item, undefined, undefined, undefined, undefined, fakeContextKeyService, fakeCommandService);
	return enabled ? action : Object.assign(action, { enabled: false });
}

suite('SAEngine - ribbon model', () => {

	ensureNoDisposablesAreLeakedInTestSuite();

	test('parseRibbonGroup sorts navigation first, numeric prefixes numerically, and empty last', () => {
		const rawGroups = ['10_Report', '2_Loads', 'navigation', '', 'Custom', '1_Project'];
		const parsed = rawGroups.map(g => parseRibbonGroup(g, key => key === 'Loads' ? 'Gravity Loads' : undefined));
		parsed.sort((a, b) => a.order - b.order || a.key.localeCompare(b.key));
		assert.deepStrictEqual(
			parsed.map(p => `${p.key}:${p.label}`),
			['navigation:General', 'Project:Project', 'Loads:Gravity Loads', 'Report:Report', 'Custom:Custom', ':More']
		);
	});

	test('packRibbonColumns packs large items alone and small items 3 high', () => {
		const columns = packRibbonColumns([
			{ id: 's1', size: 'small' },
			{ id: 's2', size: 'small' },
			{ id: 'l1', size: 'large' },
			{ id: 's3', size: 'small' },
			{ id: 's4', size: 'small' },
			{ id: 's5', size: 'small' },
			{ id: 's6', size: 'small' },
		]);
		assert.deepStrictEqual(
			columns.map(col => col.kind === 'large' ? `L:${col.item.id}` : `S:[${col.items.map(i => i.id).join(',')}]`),
			['S:[s1,s2]', 'L:l1', 'S:[s3,s4,s5]', 'S:[s6]']
		);
	});

	test('buildRibbonGroups applies numeric group ordering, size hints, split primary actions, and custom groups', () => {
		const submenuId = MenuId.for('SaengineRibbon.TestSubmenu');
		const subPrimary = makeMenuAction('test.sub.primary', 'Primary');
		const subSecondary = makeMenuAction('test.sub.secondary', 'Secondary');
		const submenuAction = new SubmenuItemAction(
			{ title: 'Open', submenu: submenuId, isSplitButton: true },
			undefined,
			[subSecondary, subPrimary]
		);

		const hintDisposable = registerRibbonItemHint('test.a', { size: 'small', label: 'Short A' });
		const subHintDisposable = registerRibbonItemHint(submenuId.id, { size: 'large', primaryCommandId: 'test.sub.primary' });
		const previousSolverLabel = getRibbonGroupLabel('Solver');
		const previousHomeCustomGroups = [...getRibbonCustomGroups('home')];
		const labelDisposable = registerRibbonGroupLabel('Solver', 'Analysis Solver');
		// Home has the stages of the project in a program with more than one of them.
		const workflow = stageCount(part => ownsPart(thisProgram, part)) > 1 ? ['3:Workflow'] : [];
		const customDisposable = registerRibbonCustomGroup({
			tabId: 'home',
			group: '20_TestWorkflow',
			label: 'Test Workflow',
			render: () => ({ dispose: () => undefined }),
		});

		try {
			const groups = buildRibbonGroups(
				[
					['10_Solver', [makeMenuAction('test.a', 'Alpha'), makeMenuAction('test.b', 'Beta'), makeMenuAction('test.c', 'Gamma')]],
					['1_Project', [submenuAction, makeMenuAction('test.solo', 'Solo')]],
				],
				getRibbonCustomGroups('home')
			);

			assert.deepStrictEqual(groups.map(g => `${g.order}:${g.label}`), ['1:Project', ...workflow, '10:Analysis Solver', '20:Test Workflow']);
			assert.strictEqual(groups.at(-1)?.custom?.group, '20_TestWorkflow');

			// 1_Project: submenuAction (explicit large split) + test.solo (default large because <=2 items)
			const projectCols = groups[0].columns;
			assert.strictEqual(projectCols.length, 2);
			assert.strictEqual(projectCols[0].kind, 'large');
			assert.strictEqual(projectCols[0].item.kind, 'submenu');
			if (projectCols[0].kind === 'large' && projectCols[0].item.kind === 'submenu') {
				assert.strictEqual(projectCols[0].item.isSplit, true);
				assert.strictEqual(projectCols[0].item.primaryAction?.id, 'test.sub.primary');
			}

			// 10_Solver: 3 items -> default small, test.a uses Short A label, packed into 1 stack of 3
			const solverCols = groups[1 + workflow.length].columns;
			assert.strictEqual(solverCols.length, 1);
			assert.strictEqual(solverCols[0].kind, 'stack');
			if (solverCols[0].kind === 'stack') {
				assert.deepStrictEqual(solverCols[0].items.map(i => i.label), ['Short A', 'Beta', 'Gamma']);
			}
		} finally {
			customDisposable.dispose();
			labelDisposable.dispose();
			subHintDisposable.dispose();
			hintDisposable.dispose();
		}

		assert.strictEqual(getRibbonItemHint('test.a'), undefined);
		assert.strictEqual(getRibbonGroupLabel('Solver'), previousSolverLabel);
		assert.deepStrictEqual(getRibbonCustomGroups('home'), previousHomeCustomGroups);
	});

	test('RIBBON_TABS defines Home, Project, and contextual engineering tabs', () => {
		assert.deepStrictEqual(
			RIBBON_TABS.map(t => t.id),
			[
				'home', 'project', 'overviewParts', 'overviewActivity', 'overviewTasks', 'overviewLearning', 'overviewDashboard', 'overviewTeam',
				'soil', 'soilTests', 'soilBearing', 'soilSeismic', 'soilEarth', 'soilSite', 'soilProfile', 'soilReport', 'soilDesign', 'settings',
				'settingsLoads', 'settingsHazard', 'settingsOverrides', 'settingsOccupancy', 'settingsFoundation', 'settingsDrawings',
				'settingsCodeLibraries', 'settingsCodeLocalisation', 'settingsCodeValuesLimits', 'settingsCodeValuesAnchorage',
				'settingsCodeValuesDetailing', 'settingsDrawingsSheetStandards', 'settingsDrawingsLineStyles', 'settingsDrawingsPenSets',
				'settingsFoundationSoil', 'settingsFoundationPiles', 'settingsFoundationExcavation', 'settingsHazardMaps', 'settingsHazardReturn',
				'settingsHazardSnowThermal', 'settingsLoadsLiveTables', 'settingsLoadsSelfWeight', 'settingsLoadsMoving', 'settingsChecks',
				'settingsUnits', 'settingsAudit', 'library', 'libraryConcrete', 'libraryMasonry', 'libraryCompliance', 'materialsSteel',
				'materialsTests', 'materialsMapping', 'librarySections', 'libraryObjects', 'libraryChecks', 'objDesigner', 'objRebar', 'objWalls',
				'objectsBoltsWelds', 'plan', 'planLoads', 'planModelling', 'planChecks', 'grid', 'stories', 'gridCoords', 'members', 'memberGroups',
				'memberData', 'planGridsSite', 'planGridsReference', 'planGridsOpenings', 'planGridsLevelTemplates', 'planMembersProperties',
				'planMembersReleases', 'planMembersBracing', 'planMembersCamber', 'planPlanDiaphragms', 'planPlanZones', 'planPlanCoordination',
				'architecture', 'architectureRooms', 'architectureExchange', 'architectureEnvironment', 'architectureEnvelope', 'architectureFinishes',
				'architectureChecks', 'bim3d', 'bimExchange', 'bimFabrication', 'bimStudies', 'bimView', 'bimNavigation', 'bimAdditions', 'bimSummary',
				'bimQuantities', 'bimQa', 'bim3dAppearance', 'bim3dAnnotations', 'bim3dInterference', 'bimAdditionsFamilies',
				'bimAdditionsConnections', 'bimAdditionsOpenings', 'bimAdditionsCurtain', 'bimAdditionsMassing', 'bimSummaryCarbonCost',
				'bimSummaryCompliance', 'bimSummaryVersioning', 'mepCoordination', 'mepIssues', 'mepPlumbing', 'mepPlumbingDesign', 'mepHvac',
				'mepHvacAnalysis', 'mepElectrical', 'mepPowerSystems', 'mepFire', 'mepFireSystems', 'mepSystems', 'mepClash', 'mepViews',
				'mepDrainage', 'mepFixtures', 'mepDucts', 'mepEquipment', 'mepLighting', 'mepContainment', 'mepLowVoltage', 'mepSprinkler', 'mepSmoke',
				'mepBrowser', 'mepFabrication', 'mepCommissioning', 'mepCoordinationClearances', 'mepCoordinationPenetrations',
				'mepCoordinationSequencing', 'mepElectricalCableSizing', 'mepElectricalEarthing', 'mepFireAlarmZoning', 'mepFireExtinguishers',
				'mepFireDampers', 'mepHvacPipes', 'mepHvacTerminals', 'mepHvacControls', 'mepPlumbingHeating', 'mepPlumbingRainwater',
				'mepPlumbingQuality', 'mepSystemsZoning', 'mepSystemsBalancing', 'mepSystemsMaintenance', 'analyze', 'results', 'design', 'femLoads',
				'femSeismic', 'femWind', 'femNonlinear', 'femServiceability', 'femMesh', 'femModel', 'femCharts', 'femTables', 'femDynamics',
				'femHinges', 'femCapacity', 'femDetailing', 'femCode', 'femCfd', 'femCfdResults', 'femWindClimate', 'femStrutTie', 'femStmResults',
				'femStmRegions', 'femCfdTurbulence', 'femCfdSolver', 'femCfdPedestrian', 'femCfdDispersion', 'femChartsEnvelopes',
				'femChartsTimeSeries', 'femDesignOptimisation', 'femDesignConnections', 'femDesignFire', 'femDesignSeismicDetailing',
				'femModelDiaphragms', 'femPushoverTarget', 'femPushoverPattern', 'femPushoverPerformance', 'femPushoverMechanism', 'femStmTopology',
				'femStmNodes', 'femStmTies', 'femStmLoadPaths', 'foundations', 'foundationsPiles', 'foundationsPileAnalysis', 'foundationsRetaining',
				'foundationsSpecial', 'foundationsReport', 'foundationsDetailing', 'foundationsLoads', 'boq', 'boqCosting', 'boqSchedule',
				'boqTakeoff', 'boqLibrary', 'boqReconcile', 'boqReports', 'documents', 'documentsDrawings', 'documentsSheets', 'documentsSchedules',
				'documentsReports', 'docMarkup', 'docTemplate', 'docFields', 'docWorksheet', 'docCalc', 'docCharts', 'documentsDrawingViewTemplates',
				'documentsDrawingAnnotation', 'documentsDrawingTitleBlocks', 'documentsReportDataLinks', 'documentsReportPagination',
				'documentsReportDistribution', 'documentsWorksheetUnits', 'documentsWorksheetValidation', 'documentsWorksheetLibraries',
				'documentsWorksheetCollaboration', 'studies', 'studiesDesign', 'studiesEnvironment', 'studiesSite', 'studiesVerification',
				'studiesRisk', 'studiesOptimisation', 'draft', 'insert', 'annotate', 'parametric', 'view', 'manage', 'output', 'exportsExchange',
				'exportsFabrication', 'exportsArchive', 'exportsPublish', 'exportsBatchExport', 'exportsDataMapping', 'exportsSecure',
			]
		);
		const home = RIBBON_TABS.find(t => t.id === 'home');
		assert.ok(home && !home.contextual && !home.when);
		const project = RIBBON_TABS.find(t => t.id === 'project');
		assert.ok(project && !project.contextual && project.when);
		for (const tab of RIBBON_TABS) {
			if (tab.id !== 'home' && tab.id !== 'project') {
				// The Overview's catalog tabs sit with Home and Project, not contextual.
				assert.strictEqual(tab.contextual, !tab.id.startsWith('overview'), `Expected ${tab.id} to be contextual`);
				assert.ok(tab.when, `Expected ${tab.id} to have a when rule`);
			}
		}
		assert.ok(RIBBON_TABS.find(t => t.id === 'draft')?.contextualTag);
	});

	test('isRibbonHidden hides the ribbon on the Start page only while no project is open', () => {
		const start = 'workbench.editor.saengine.start';
		const hidden = (editorId: string, projectOpen: boolean) => isRibbonHidden(contextFor({
			[ActiveEditorContext.key]: editorId,
			[SAENGINE_PROJECT_OPEN_CONTEXT]: projectOpen,
		}));
		assert.strictEqual(hidden(start, false), true);
		assert.strictEqual(hidden('', false), true, 'no editor, no project');
		assert.strictEqual(hidden(start, true), false);
		assert.strictEqual(hidden(SAENGINE_EDITOR_IDS.overview, true), false);
		// Windows that work without a project keep their contextual tabs.
		assert.strictEqual(hidden(SAENGINE_EDITOR_IDS.settings, false), false);
		assert.strictEqual(hidden(SAENGINE_EDITOR_IDS.library, false), false);
	});

	test('Soil shows Home and the soil tabs with its report, Home and Project without', () => {
		const soil = { id: 'soil', name: 'SAEngine Soil', parts: ['soil'], homePart: 'soil' };
		const visible = (editorId: string) => getVisibleRibbonTabs(contextFor({ [ActiveEditorContext.key]: editorId, [SAENGINE_PROJECT_OPEN_CONTEXT]: true }), RIBBON_TABS, soil).map(tab => tab.id);
		assert.deepStrictEqual({ report: visible(SAENGINE_EDITOR_IDS.soil), overview: visible(SAENGINE_EDITOR_IDS.overview) }, {
			report: ['home', 'soil', 'soilTests', 'soilBearing', 'soilSeismic', 'soilEarth', 'soilSite', 'soilProfile', 'soilReport', 'soilDesign'],
			overview: ['home', 'project'],
		});
	});

	test('buildRibbonGroups leaves out items whose command a program does not have', () => {
		const submenu = (id: string, ...actions: MenuItemAction[]) => new SubmenuItemAction({ title: id, submenu: new MenuId(`test.commandLookup.${id}`) }, undefined, actions);
		const groups: [string, (MenuItemAction | SubmenuItemAction)[]][] = [
			['1_Mixed', [makeMenuAction('test.has', 'A'), makeMenuAction('saengine.lacks', 'B'), submenu('some', makeMenuAction('test.has', 'A'), makeMenuAction('saengine.lacks', 'B')), submenu('none', makeMenuAction('saengine.lacks', 'B'))]],
			['2_Gone', [makeMenuAction('saengine.lacks', 'B')]],
		];
		const shown = (commandLookup?: (id: string) => boolean) => buildRibbonGroups(groups, [], { commandLookup }).map(group => `${group.key}: ${group.columns.flatMap(column => column.kind === 'large' ? [column.item] : column.items).map(({ action: item }) => item instanceof SubmenuItemAction ? `[${item.actions.map(action => action.id).join(' ')}]` : item?.id).join(' ')}`);
		assert.deepStrictEqual({ single: shown(), program: shown(id => id !== 'saengine.lacks') }, {
			single: ['Mixed: test.has saengine.lacks [test.has saengine.lacks] [saengine.lacks]', 'Gone: saengine.lacks'],
			program: ['Mixed: test.has [test.has]'],
		});
	});

	test('getVisibleRibbonTabs shows only contextual tabs for soil, floor plan, CAD, FEM and other editors', () => {
		const visibleIds = (editorId: string, panelPart = '', subView = '') => visibleTabsOfSaengine(contextFor({
			[ActiveEditorContext.key]: editorId,
			[SAENGINE_DATA_PANEL_PART_CONTEXT]: panelPart,
			[SAENGINE_SUB_VIEW_CONTEXT]: subView,
		})).map(t => t.id);

		assert.deepStrictEqual(visibleIds(SAENGINE_EDITOR_IDS.soil), ['home', 'soil', 'soilTests', 'soilBearing', 'soilSeismic', 'soilEarth', 'soilSite', 'soilProfile', 'soilReport', 'soilDesign']);
		assert.deepStrictEqual(visibleIds(SAENGINE_EDITOR_IDS.settings, '', 'settings.project'), ['home', 'settings', 'settingsOccupancy', 'settingsCodeLibraries', 'settingsCodeLocalisation', 'settingsChecks', 'settingsUnits', 'settingsAudit']);
		assert.deepStrictEqual(visibleIds(SAENGINE_EDITOR_IDS.codePacks, '', 'settings.packages'), ['home', 'settings', 'settingsOccupancy', 'settingsCodeLibraries', 'settingsCodeLocalisation', 'settingsChecks', 'settingsUnits', 'settingsAudit']);
		assert.deepStrictEqual(visibleIds(SAENGINE_EDITOR_IDS.library), ['home', 'library', 'libraryConcrete', 'libraryMasonry', 'libraryCompliance', 'materialsSteel', 'materialsTests', 'materialsMapping', 'librarySections', 'libraryObjects', 'libraryChecks', 'objDesigner', 'objRebar', 'objWalls', 'objectsBoltsWelds']);
		assert.deepStrictEqual(visibleIds(SAENGINE_EDITOR_IDS.sectionDesigner), ['home', 'library', 'libraryConcrete', 'libraryMasonry', 'libraryCompliance', 'materialsSteel', 'materialsTests', 'materialsMapping', 'librarySections', 'libraryObjects', 'libraryChecks', 'objDesigner', 'objRebar', 'objWalls', 'objectsBoltsWelds']);
		assert.deepStrictEqual(visibleIds(SAENGINE_EDITOR_IDS.floorPlan), ['home', 'plan', 'planLoads', 'planModelling', 'planChecks', 'planPlanDiaphragms', 'planPlanZones', 'planPlanCoordination', 'draft', 'insert', 'annotate', 'parametric', 'view', 'manage', 'output']);
		assert.deepStrictEqual(visibleIds(SAENGINE_EDITOR_IDS.grids), ['home', 'plan', 'planLoads', 'planModelling', 'planChecks', 'planPlanDiaphragms', 'planPlanZones', 'planPlanCoordination']);
		assert.deepStrictEqual(visibleIds(SAENGINE_EDITOR_IDS.membersTable), ['home', 'plan', 'planLoads', 'planModelling', 'planChecks', 'planPlanDiaphragms', 'planPlanZones', 'planPlanCoordination']);
		assert.deepStrictEqual(visibleIds(SAENGINE_EDITOR_IDS.structureModeler), ['home', 'plan', 'planLoads', 'planModelling', 'planChecks', 'planPlanDiaphragms', 'planPlanZones', 'planPlanCoordination']);
		assert.deepStrictEqual(visibleIds(SAENGINE_EDITOR_IDS.structure), ['home', 'plan', 'planLoads', 'planModelling', 'planChecks', 'planPlanDiaphragms', 'planPlanZones', 'planPlanCoordination']);
		assert.deepStrictEqual(visibleIds(SAENGINE_EDITOR_IDS.cad), ['home', 'draft', 'insert', 'annotate', 'parametric', 'view', 'manage', 'output']);
		assert.deepStrictEqual(visibleIds(SAENGINE_EDITOR_IDS.architecture), ['home', 'architecture', 'architectureRooms', 'architectureExchange', 'architectureEnvironment', 'architectureEnvelope', 'architectureFinishes', 'architectureChecks']);
		assert.deepStrictEqual(visibleIds(SAENGINE_EDITOR_IDS.building, '', 'bim.3d'), ['home', 'bim3d', 'bimStudies', 'bimView', 'bimNavigation', 'bim3dAppearance', 'bim3dAnnotations', 'bim3dInterference']);
		assert.deepStrictEqual(visibleIds(SAENGINE_EDITOR_IDS.mep, '', 'mep.coordination'), ['home', 'mepCoordination', 'mepIssues', 'mepClash', 'mepViews', 'mepCoordinationClearances', 'mepCoordinationPenetrations', 'mepCoordinationSequencing']);
		assert.deepStrictEqual(visibleIds(SAENGINE_EDITOR_IDS.mep, '', 'mep.coordination.data'), ['home', 'mepCoordination', 'mepIssues', 'mepClash', 'mepViews', 'mepCoordinationClearances', 'mepCoordinationPenetrations', 'mepCoordinationSequencing']);
		assert.deepStrictEqual(visibleIds(SAENGINE_EDITOR_IDS.mep, '', 'mep.coordination.results'), ['home', 'mepCoordination', 'mepIssues', 'mepClash', 'mepViews', 'mepCoordinationClearances', 'mepCoordinationPenetrations', 'mepCoordinationSequencing']);
		assert.deepStrictEqual(visibleIds(SAENGINE_EDITOR_IDS.mep, '', 'mep.plumbing'), ['home', 'mepPlumbing', 'mepPlumbingDesign', 'mepDrainage', 'mepFixtures', 'mepPlumbingHeating', 'mepPlumbingRainwater', 'mepPlumbingQuality']);
		assert.deepStrictEqual(visibleIds(SAENGINE_EDITOR_IDS.mep, '', 'mep.plumbing.data'), ['home', 'mepPlumbing', 'mepPlumbingDesign', 'mepDrainage', 'mepFixtures', 'mepPlumbingHeating', 'mepPlumbingRainwater', 'mepPlumbingQuality']);
		assert.deepStrictEqual(visibleIds(SAENGINE_EDITOR_IDS.mep, '', 'mep.plumbing.results'), ['home', 'mepPlumbing', 'mepPlumbingDesign', 'mepDrainage', 'mepFixtures', 'mepPlumbingHeating', 'mepPlumbingRainwater', 'mepPlumbingQuality']);
		assert.deepStrictEqual(visibleIds(SAENGINE_EDITOR_IDS.mep, '', 'mep.hvac'), ['home', 'mepHvac', 'mepHvacAnalysis', 'mepDucts', 'mepEquipment', 'mepHvacPipes', 'mepHvacTerminals', 'mepHvacControls']);
		assert.deepStrictEqual(visibleIds(SAENGINE_EDITOR_IDS.mep, '', 'mep.hvac.data'), ['home', 'mepHvac', 'mepHvacAnalysis', 'mepDucts', 'mepEquipment', 'mepHvacPipes', 'mepHvacTerminals', 'mepHvacControls']);
		assert.deepStrictEqual(visibleIds(SAENGINE_EDITOR_IDS.mep, '', 'mep.hvac.results'), ['home', 'mepHvac', 'mepHvacAnalysis', 'mepDucts', 'mepEquipment', 'mepHvacPipes', 'mepHvacTerminals', 'mepHvacControls']);
		assert.deepStrictEqual(visibleIds(SAENGINE_EDITOR_IDS.mep, '', 'mep.electrical'), ['home', 'mepElectrical', 'mepPowerSystems', 'mepLighting', 'mepContainment', 'mepLowVoltage', 'mepElectricalCableSizing', 'mepElectricalEarthing']);
		assert.deepStrictEqual(visibleIds(SAENGINE_EDITOR_IDS.mep, '', 'mep.electrical.data'), ['home', 'mepElectrical', 'mepPowerSystems', 'mepLighting', 'mepContainment', 'mepLowVoltage', 'mepElectricalCableSizing', 'mepElectricalEarthing']);
		assert.deepStrictEqual(visibleIds(SAENGINE_EDITOR_IDS.mep, '', 'mep.electrical.results'), ['home', 'mepElectrical', 'mepPowerSystems', 'mepLighting', 'mepContainment', 'mepLowVoltage', 'mepElectricalCableSizing', 'mepElectricalEarthing']);
		assert.deepStrictEqual(visibleIds(SAENGINE_EDITOR_IDS.mep, '', 'mep.fire'), ['home', 'mepFire', 'mepFireSystems', 'mepSprinkler', 'mepSmoke', 'mepFireAlarmZoning', 'mepFireExtinguishers', 'mepFireDampers']);
		assert.deepStrictEqual(visibleIds(SAENGINE_EDITOR_IDS.mep, '', 'mep.fire.data'), ['home', 'mepFire', 'mepFireSystems', 'mepSprinkler', 'mepSmoke', 'mepFireAlarmZoning', 'mepFireExtinguishers', 'mepFireDampers']);
		assert.deepStrictEqual(visibleIds(SAENGINE_EDITOR_IDS.mep, '', 'mep.fire.results'), ['home', 'mepFire', 'mepFireSystems', 'mepSprinkler', 'mepSmoke', 'mepFireAlarmZoning', 'mepFireExtinguishers', 'mepFireDampers']);
		assert.deepStrictEqual(visibleIds(SAENGINE_EDITOR_IDS.mep, '', 'mep.systems'), ['home', 'mepSystems', 'mepBrowser', 'mepFabrication', 'mepCommissioning', 'mepSystemsZoning', 'mepSystemsBalancing', 'mepSystemsMaintenance']);
		assert.deepStrictEqual(visibleIds(SAENGINE_EDITOR_IDS.femModel, '', 'fem.model'), ['home', 'analyze', 'results', 'femLoads', 'femSeismic', 'femWind', 'femMesh', 'femModel', 'femModelDiaphragms']);
		assert.deepStrictEqual(visibleIds(SAENGINE_EDITOR_IDS.femModel, '', 'fem.pushover'), ['home', 'femNonlinear', 'femHinges', 'femCapacity', 'femPushoverTarget', 'femPushoverPattern', 'femPushoverPerformance', 'femPushoverMechanism']);
		assert.deepStrictEqual(visibleIds(SAENGINE_EDITOR_IDS.femResults, '', 'fem.charts'), ['home', 'results', 'femServiceability', 'femCharts', 'femTables', 'femDynamics', 'femChartsEnvelopes', 'femChartsTimeSeries']);
		assert.deepStrictEqual(visibleIds(SAENGINE_EDITOR_IDS.femCfdWind, '', 'fem.model'), ['home', 'analyze', 'results', 'femLoads', 'femSeismic', 'femWind', 'femMesh', 'femModel', 'femModelDiaphragms']);
		assert.deepStrictEqual(visibleIds(SAENGINE_EDITOR_IDS.femDesignProposal, '', 'fem.design'), ['home', 'design', 'femDetailing', 'femCode', 'femDesignOptimisation', 'femDesignConnections', 'femDesignFire', 'femDesignSeismicDetailing']);
		assert.deepStrictEqual(visibleIds(SAENGINE_EDITOR_IDS.femStrutAndTie, '', 'fem.design'), ['home', 'design', 'femDetailing', 'femCode', 'femDesignOptimisation', 'femDesignConnections', 'femDesignFire', 'femDesignSeismicDetailing']);

		assert.deepStrictEqual(visibleIds(SAENGINE_EDITOR_IDS.substructure), ['home', 'foundations', 'foundationsPiles', 'foundationsPileAnalysis', 'foundationsRetaining', 'foundationsSpecial', 'foundationsReport', 'foundationsDetailing', 'foundationsLoads']);
		assert.deepStrictEqual(visibleIds(SAENGINE_EDITOR_IDS.boq), ['home', 'boq', 'boqCosting', 'boqSchedule', 'boqTakeoff', 'boqLibrary', 'boqReconcile', 'boqReports']);
		assert.deepStrictEqual(visibleIds(SAENGINE_EDITOR_IDS.rates), ['home', 'boq', 'boqCosting', 'boqSchedule', 'boqTakeoff', 'boqLibrary', 'boqReconcile', 'boqReports']);
		assert.deepStrictEqual(visibleIds(SAENGINE_EDITOR_IDS.exports), ['home', 'output', 'exportsExchange', 'exportsFabrication', 'exportsArchive', 'exportsPublish', 'exportsBatchExport', 'exportsDataMapping', 'exportsSecure']);
		assert.deepStrictEqual(visibleIds(SAENGINE_EDITOR_IDS.drawingPreview), ['home', 'documents', 'documentsDrawings', 'documentsSheets', 'docMarkup', 'documentsDrawingViewTemplates', 'documentsDrawingAnnotation', 'documentsDrawingTitleBlocks']);
		assert.deepStrictEqual(visibleIds(SAENGINE_EDITOR_IDS.reportTemplate), ['home', 'documents', 'documentsDrawings', 'documentsSheets', 'docMarkup', 'documentsDrawingViewTemplates', 'documentsDrawingAnnotation', 'documentsDrawingTitleBlocks']);
		assert.deepStrictEqual(visibleIds(SAENGINE_EDITOR_IDS.worksheet), ['home', 'documents', 'documentsDrawings', 'documentsSheets', 'docMarkup', 'documentsDrawingViewTemplates', 'documentsDrawingAnnotation', 'documentsDrawingTitleBlocks']);
		assert.deepStrictEqual(visibleIds(SAENGINE_EDITOR_IDS.officeTools), ['home', 'studies', 'studiesDesign', 'studiesEnvironment', 'studiesSite', 'studiesVerification', 'studiesRisk', 'studiesOptimisation']);
		assert.deepStrictEqual(visibleIds(SAENGINE_EDITOR_IDS.studies), ['home', 'studies', 'studiesDesign', 'studiesEnvironment', 'studiesSite', 'studiesVerification', 'studiesRisk', 'studiesOptimisation']);
		assert.deepStrictEqual(visibleIds(SAENGINE_EDITOR_IDS.graph), ['home', 'studies', 'studiesDesign', 'studiesEnvironment', 'studiesSite', 'studiesVerification', 'studiesRisk', 'studiesOptimisation']);
		assert.deepStrictEqual(visibleIds(SAENGINE_EDITOR_IDS.overview), ['home', 'project', 'overviewParts', 'overviewActivity', 'overviewTasks', 'overviewLearning', 'overviewDashboard', 'overviewTeam']);
		assert.deepStrictEqual(visibleIds(''), ['home', 'project', 'overviewParts', 'overviewActivity', 'overviewTasks', 'overviewLearning', 'overviewDashboard', 'overviewTeam']);

		// Each sub-window shows only its own tabs (owner, 2026-11-23).
		assert.deepStrictEqual(visibleIds(SAENGINE_EDITOR_IDS.grids, '', 'plan.grids'), ['home', 'grid', 'stories', 'gridCoords', 'planGridsSite', 'planGridsReference', 'planGridsOpenings', 'planGridsLevelTemplates']);
		assert.deepStrictEqual(visibleIds(SAENGINE_EDITOR_IDS.membersTable, '', 'plan.members'), ['home', 'members', 'memberGroups', 'memberData', 'planMembersProperties', 'planMembersReleases', 'planMembersBracing', 'planMembersCamber']);
		assert.deepStrictEqual(visibleIds(SAENGINE_EDITOR_IDS.library, '', 'library.materials'), ['home', 'library', 'libraryConcrete', 'libraryMasonry', 'libraryCompliance', 'materialsSteel', 'materialsTests', 'materialsMapping']);
		assert.deepStrictEqual(visibleIds(SAENGINE_EDITOR_IDS.library, '', 'library.objects'), ['home', 'librarySections', 'libraryObjects', 'libraryChecks', 'objDesigner', 'objRebar', 'objWalls', 'objectsBoltsWelds']);
		assert.deepStrictEqual(visibleIds(SAENGINE_EDITOR_IDS.settings, '', 'settings.seismic'), ['home', 'settingsHazard', 'settingsHazardMaps', 'settingsHazardReturn', 'settingsHazardSnowThermal', 'settingsChecks', 'settingsUnits', 'settingsAudit']);
		assert.deepStrictEqual(visibleIds(SAENGINE_EDITOR_IDS.femCfdWind, '', 'fem.cfd'), ['home', 'femCfd', 'femCfdResults', 'femWindClimate', 'femCfdTurbulence', 'femCfdSolver', 'femCfdPedestrian', 'femCfdDispersion']);
		assert.deepStrictEqual(visibleIds(SAENGINE_EDITOR_IDS.femStrutAndTie, '', 'fem.stm'), ['home', 'femStrutTie', 'femStmResults', 'femStmRegions', 'femStmTopology', 'femStmNodes', 'femStmTies', 'femStmLoadPaths']);
		assert.deepStrictEqual(visibleIds(SAENGINE_EDITOR_IDS.reportTemplate, '', 'documents.report'), ['home', 'documentsSchedules', 'documentsReports', 'docTemplate', 'docFields', 'documentsReportDataLinks', 'documentsReportPagination', 'documentsReportDistribution']);
		assert.deepStrictEqual(visibleIds(SAENGINE_EDITOR_IDS.worksheet, '', 'documents.worksheet'), ['home', 'docWorksheet', 'docCalc', 'docCharts', 'documentsWorksheetUnits', 'documentsWorksheetValidation', 'documentsWorksheetLibraries', 'documentsWorksheetCollaboration']);
		assert.deepStrictEqual(visibleIds(SAENGINE_EDITOR_IDS.building, '', 'bim.summary'), ['home', 'bimExchange', 'bimSummary', 'bimQuantities', 'bimQa', 'bimSummaryCarbonCost', 'bimSummaryCompliance', 'bimSummaryVersioning']);
		assert.deepStrictEqual(visibleIds(SAENGINE_EDITOR_IDS.building, '', 'bim.additions'), ['home', 'bimFabrication', 'bimAdditions', 'bimAdditionsFamilies', 'bimAdditionsConnections', 'bimAdditionsOpenings', 'bimAdditionsCurtain', 'bimAdditionsMassing']);

		// Owner (2026-11-23): at least 7 tabs besides Home in every window and sub-window.
		const subWindows: [string, string][] = [
			[SAENGINE_EDITOR_IDS.soil, ''], [SAENGINE_EDITOR_IDS.settings, 'settings.project'], [SAENGINE_EDITOR_IDS.settings, 'settings.areaLoads'],
			[SAENGINE_EDITOR_IDS.settings, 'settings.seismic'], [SAENGINE_EDITOR_IDS.settings, 'settings.foundation'], [SAENGINE_EDITOR_IDS.settings, 'settings.drawings'],
			[SAENGINE_EDITOR_IDS.settings, 'settings.codeOverrides'], [SAENGINE_EDITOR_IDS.library, 'library.materials'], [SAENGINE_EDITOR_IDS.library, 'library.objects'],
			[SAENGINE_EDITOR_IDS.structureModeler, ''], [SAENGINE_EDITOR_IDS.grids, 'plan.grids'], [SAENGINE_EDITOR_IDS.membersTable, 'plan.members'],
			[SAENGINE_EDITOR_IDS.architecture, ''], [SAENGINE_EDITOR_IDS.building, 'bim.3d'], [SAENGINE_EDITOR_IDS.building, 'bim.additions'],
			[SAENGINE_EDITOR_IDS.building, 'bim.summary'], [SAENGINE_EDITOR_IDS.mep, 'mep.coordination'], [SAENGINE_EDITOR_IDS.mep, 'mep.plumbing'],
			[SAENGINE_EDITOR_IDS.mep, 'mep.hvac'], [SAENGINE_EDITOR_IDS.mep, 'mep.electrical'], [SAENGINE_EDITOR_IDS.mep, 'mep.fire'],
			[SAENGINE_EDITOR_IDS.mep, 'mep.systems'], [SAENGINE_EDITOR_IDS.femModel, 'fem.model'], [SAENGINE_EDITOR_IDS.femModel, 'fem.pushover'],
			[SAENGINE_EDITOR_IDS.femResults, 'fem.charts'], [SAENGINE_EDITOR_IDS.femDesignProposal, 'fem.design'], [SAENGINE_EDITOR_IDS.femCfdWind, 'fem.cfd'],
			[SAENGINE_EDITOR_IDS.femStrutAndTie, 'fem.stm'], [SAENGINE_EDITOR_IDS.substructure, ''], [SAENGINE_EDITOR_IDS.boq, ''],
			[SAENGINE_EDITOR_IDS.drawingPreview, 'documents.drawing'], [SAENGINE_EDITOR_IDS.reportTemplate, 'documents.report'], [SAENGINE_EDITOR_IDS.worksheet, 'documents.worksheet'],
			[SAENGINE_EDITOR_IDS.studies, ''], [SAENGINE_EDITOR_IDS.exports, ''], [SAENGINE_EDITOR_IDS.overview, ''],
		];
		assert.deepStrictEqual(subWindows.map(([editorId, subView]) => `${editorId} ${subView}`).filter((_, i) => visibleIds(subWindows[i][0], '', subWindows[i][1]).length - 1 < 7), []);

		// Data panels show the contextual tabs of their owning part.
		assert.deepStrictEqual(visibleIds(SAENGINE_EDITOR_IDS.dataPanel, resolveDataPanelPart('saengine.mep.electrical.boards', 'mep'), resolveDataPanelSubView('saengine.mep.electrical.boards')), ['home', 'mepElectrical', 'mepPowerSystems', 'mepLighting', 'mepContainment', 'mepLowVoltage', 'mepElectricalCableSizing', 'mepElectricalEarthing']);
		assert.deepStrictEqual(visibleIds(SAENGINE_EDITOR_IDS.dataPanel, resolveDataPanelPart('saengine.analyze.runDerive', 'fem'), 'fem.model'), ['home', 'analyze', 'results', 'femLoads', 'femSeismic', 'femWind', 'femMesh', 'femModel', 'femModelDiaphragms']);
		assert.deepStrictEqual(visibleIds(SAENGINE_EDITOR_IDS.dataPanel, resolveDataPanelPart('saengine.drawings.scopeBoxes', 'exports')), ['home', 'documents', 'documentsDrawings', 'documentsSheets', 'docMarkup', 'documentsDrawingViewTemplates', 'documentsDrawingAnnotation', 'documentsDrawingTitleBlocks']);
		assert.deepStrictEqual(visibleIds(SAENGINE_EDITOR_IDS.dataPanel, resolveDataPanelPart('saengine.bim.exportIfcOptions', 'exports')), ['home', 'output', 'exportsExchange', 'exportsFabrication', 'exportsArchive', 'exportsPublish', 'exportsBatchExport', 'exportsDataMapping', 'exportsSecure']);
		assert.deepStrictEqual(visibleIds(SAENGINE_EDITOR_IDS.dataPanel, resolveDataPanelPart('saengine.studies.annualEnergy', 'mep')), ['home', 'studies', 'studiesDesign', 'studiesEnvironment', 'studiesSite', 'studiesVerification', 'studiesRisk', 'studiesOptimisation']);
		assert.deepStrictEqual(visibleIds(SAENGINE_EDITOR_IDS.dataPanel, resolveDataPanelPart('saengine.manage.verificationManual', 'fem'), 'fem.model'), ['home', 'analyze', 'results', 'femLoads', 'femSeismic', 'femWind', 'femMesh', 'femModel', 'femModelDiaphragms']);
		assert.deepStrictEqual(visibleIds(SAENGINE_EDITOR_IDS.dataPanel, resolveDataPanelPart('saengine.u6e.bim.rebarCages', 'bim3d')), ['home', 'bim3d', 'bimStudies', 'bimView', 'bimNavigation', 'bim3dAppearance', 'bim3dAnnotations', 'bim3dInterference']);
	});

	test('A ribbon tool keeps the tabs of its window, its own tab with them', () => {
		const missing = Object.keys(CATALOG_TAB_SCOPES).filter(tab => {
			const place = resolveCatalogPanel(`saengine.catalog.${tab}.anyTool`)!;
			return !visibleTabsOfSaengine(contextFor({
				[ActiveEditorContext.key]: SAENGINE_EDITOR_IDS.dataPanel,
				[SAENGINE_DATA_PANEL_PART_CONTEXT]: place.part,
				[SAENGINE_SUB_VIEW_CONTEXT]: place.subView,
			})).some(t => t.id === tab);
		});
		assert.deepStrictEqual(missing, []);
		assert.strictEqual(resolveCatalogPanel('saengine.studies.annualEnergy'), undefined);
	});

	test('Every U6e ribbon tab has at least two groups', () => {
		const menus: readonly MenuId[] = [
			RibbonMenus.FemLoads, RibbonMenus.FemSeismic, RibbonMenus.FemWind, RibbonMenus.FemNonlinear, RibbonMenus.FemServiceability,
			RibbonMenus.BimExchange, RibbonMenus.BimFabrication, RibbonMenus.BimStudies,
			RibbonMenus.ArchitectureRooms, RibbonMenus.ArchitectureExchange, RibbonMenus.ArchitectureEnvironment,
			RibbonMenus.DocumentsDrawings, RibbonMenus.DocumentsSheets, RibbonMenus.DocumentsSchedules, RibbonMenus.DocumentsReports,
			RibbonMenus.StudiesDesign, RibbonMenus.StudiesEnvironment, RibbonMenus.StudiesSite, RibbonMenus.StudiesVerification,
			RibbonMenus.ExportsExchange, RibbonMenus.ExportsFabrication, RibbonMenus.ExportsArchive,
		];
		for (const menuId of menus) {
			const groups = [...new Set(MenuRegistry.getMenuItems(menuId).map(item => item.group).filter((group): group is string => !!group))];
			assert.ok(groups.length >= 2, `Expected at least 2 groups in ${menuId.id}, got ${groups.length}`);
		}
	});

	test('Every MEP discipline tab has at least 2 groups and has no duplicate command ids across ribbon tabs', () => {
		const mepMenus: readonly MenuId[] = [
			RibbonMenus.MepCoordination,
			RibbonMenus.MepIssues,
			RibbonMenus.MepPlumbing,
			RibbonMenus.MepPlumbingDesign,
			RibbonMenus.MepHvac,
			RibbonMenus.MepHvacAnalysis,
			RibbonMenus.MepElectrical,
			RibbonMenus.MepPowerSystems,
			RibbonMenus.MepFire,
			RibbonMenus.MepFireSystems,
			RibbonMenus.MepSystems,
		];
		for (const menuId of mepMenus) {
			const groups = [...new Set(MenuRegistry.getMenuItems(menuId).map(item => item.group).filter((group): group is string => !!group))];
			assert.ok(groups.length >= 2, `Expected at least 2 groups in ${menuId.id}, got ${groups.length}`);
		}

		const duplicateIdsFor = (ribbonContext: Pick<IContextKeyService, 'contextMatchesRules'>) => {
			const occurrences = new Map<string, string[]>();
			const collect = (menuId: MenuId, tabId: string, visited: Set<string>) => {
				if (visited.has(menuId.id)) {
					return;
				}
				visited.add(menuId.id);
				for (const item of MenuRegistry.getMenuItems(menuId)) {
					if (item.when && !ribbonContext.contextMatchesRules(item.when)) {
						continue;
					}
					const groupWhen = item.group ? getRibbonGroupWhen(menuId, item.group) : undefined;
					if (groupWhen && !ribbonContext.contextMatchesRules(groupWhen)) {
						continue;
					}
					if (isIMenuItem(item)) {
						const tabs = occurrences.get(item.command.id) ?? [];
						tabs.push(tabId);
						occurrences.set(item.command.id, tabs);
					} else if (isISubmenuItem(item)) {
						collect(item.submenu, tabId, visited);
					}
				}
			};
			for (const tab of visibleTabsOfSaengine(ribbonContext)) {
				collect(tab.menuId, tab.id, new Set<string>());
			}
			return [...occurrences.entries()]
				.filter(([, tabs]) => tabs.length > 1)
				.map(([commandId, tabs]) => `${commandId} (${tabs.join(', ')})`)
				.sort();
		};
		const windows: [string, string][] = [
			[SAENGINE_EDITOR_IDS.floorPlan, ''], [SAENGINE_EDITOR_IDS.cad, ''], [SAENGINE_EDITOR_IDS.soil, ''],
			[SAENGINE_EDITOR_IDS.femModel, 'fem.model'], [SAENGINE_EDITOR_IDS.femResults, 'fem.charts'], [SAENGINE_EDITOR_IDS.building, 'bim.3d'], [SAENGINE_EDITOR_IDS.substructure, ''],
			[SAENGINE_EDITOR_IDS.boq, ''], [SAENGINE_EDITOR_IDS.exports, ''], [SAENGINE_EDITOR_IDS.architecture, ''], [SAENGINE_EDITOR_IDS.overview, ''], [SAENGINE_EDITOR_IDS.settings, 'settings.project'], [SAENGINE_EDITOR_IDS.library, ''],
			[SAENGINE_EDITOR_IDS.codePacks, 'settings.packages'], [SAENGINE_EDITOR_IDS.sectionDesigner, ''], [SAENGINE_EDITOR_IDS.rates, ''], [SAENGINE_EDITOR_IDS.drawingPreview, ''], [SAENGINE_EDITOR_IDS.studies, ''],
			[SAENGINE_EDITOR_IDS.mep, 'mep.coordination'], [SAENGINE_EDITOR_IDS.mep, 'mep.coordination.data'], [SAENGINE_EDITOR_IDS.mep, 'mep.coordination.results'],
			[SAENGINE_EDITOR_IDS.mep, 'mep.plumbing'], [SAENGINE_EDITOR_IDS.mep, 'mep.plumbing.data'], [SAENGINE_EDITOR_IDS.mep, 'mep.plumbing.results'],
			[SAENGINE_EDITOR_IDS.mep, 'mep.hvac'], [SAENGINE_EDITOR_IDS.mep, 'mep.hvac.data'], [SAENGINE_EDITOR_IDS.mep, 'mep.hvac.results'],
			[SAENGINE_EDITOR_IDS.mep, 'mep.electrical'], [SAENGINE_EDITOR_IDS.mep, 'mep.electrical.data'], [SAENGINE_EDITOR_IDS.mep, 'mep.electrical.results'],
			[SAENGINE_EDITOR_IDS.mep, 'mep.fire'], [SAENGINE_EDITOR_IDS.mep, 'mep.fire.data'], [SAENGINE_EDITOR_IDS.mep, 'mep.fire.results'],
			[SAENGINE_EDITOR_IDS.mep, 'mep.systems'],
		];
		assert.deepStrictEqual(windows.map(([editorId, subView]) => duplicateIdsFor(contextFor({
			[ActiveEditorContext.key]: editorId,
			[SAENGINE_SUB_VIEW_CONTEXT]: subView,
		}))).flat(), []);
		assert.deepStrictEqual(duplicateIdsFor(contextFor({
			[ActiveEditorContext.key]: SAENGINE_EDITOR_IDS.overview,
		})), []);
	});

	test('resolveActiveTabForEditor selects first contextual tab and remembers last tab per editor', () => {
		const tabsFor = (editorId: string, subView = '') => visibleTabsOfSaengine(contextFor({
			[ActiveEditorContext.key]: editorId,
			[SAENGINE_SUB_VIEW_CONTEXT]: subView,
		}));
		const empty = new Map<string, RibbonTabId>();

		assert.strictEqual(resolveActiveTabForEditor(SAENGINE_EDITOR_IDS.soil, tabsFor(SAENGINE_EDITOR_IDS.soil), empty), 'soil');
		assert.strictEqual(resolveActiveTabForEditor(SAENGINE_EDITOR_IDS.floorPlan, tabsFor(SAENGINE_EDITOR_IDS.floorPlan), empty), 'home');
		assert.strictEqual(resolveActiveTabForEditor(SAENGINE_EDITOR_IDS.femModel, tabsFor(SAENGINE_EDITOR_IDS.femModel, 'fem.model'), empty), 'analyze');
		assert.strictEqual(resolveActiveTabForEditor(SAENGINE_EDITOR_IDS.overview, tabsFor(SAENGINE_EDITOR_IDS.overview), empty), 'home');
		// Analysis Charts opens on its Charts tab; the Results tab's own controls are the 3D view's.
		assert.strictEqual(resolveActiveTabForEditor(SAENGINE_EDITOR_IDS.femResults, tabsFor(SAENGINE_EDITOR_IDS.femResults, 'fem.charts'), empty, 'fem.charts'), 'femCharts');

		const remembered = new Map<string, RibbonTabId>([
			[SAENGINE_EDITOR_IDS.femModel, 'results'],
			[SAENGINE_EDITOR_IDS.floorPlan, 'draft'],
			[SAENGINE_EDITOR_IDS.soil, 'home'],
			[SAENGINE_EDITOR_IDS.overview, 'project'],
		]);
		assert.strictEqual(resolveActiveTabForEditor(SAENGINE_EDITOR_IDS.femModel, tabsFor(SAENGINE_EDITOR_IDS.femModel, 'fem.model'), remembered), 'results');
		assert.strictEqual(resolveActiveTabForEditor(SAENGINE_EDITOR_IDS.floorPlan, tabsFor(SAENGINE_EDITOR_IDS.floorPlan), remembered), 'draft');
		assert.strictEqual(resolveActiveTabForEditor(SAENGINE_EDITOR_IDS.soil, tabsFor(SAENGINE_EDITOR_IDS.soil), remembered), 'home');
		assert.strictEqual(resolveActiveTabForEditor(SAENGINE_EDITOR_IDS.overview, tabsFor(SAENGINE_EDITOR_IDS.overview), remembered), 'project');

		// Falls back to first contextual tab when remembered tab is no longer visible.
		const stale = new Map<string, RibbonTabId>([[SAENGINE_EDITOR_IDS.soil, 'design']]);
		assert.strictEqual(resolveActiveTabForEditor(SAENGINE_EDITOR_IDS.soil, tabsFor(SAENGINE_EDITOR_IDS.soil), stale), 'soil');
	});

	test('computeCollapsedRibbonGroups collapses smallest-priority groups first until toolbar fits', () => {
		const groups = [
			{ key: 'Draw', order: 1, collapsePriority: 40, collapsible: true, expandedWidth: 650, collapsedWidth: 80 },
			{ key: 'Workflow', order: 2, collapsePriority: 5, collapsible: false, expandedWidth: 300, collapsedWidth: 80 },
			{ key: 'Modify', order: 2, collapsePriority: 30, collapsible: true, expandedWidth: 700, collapsedWidth: 80 },
			{ key: 'Layers', order: 3, collapsePriority: 20, collapsible: true, expandedWidth: 420, collapsedWidth: 80 },
			{ key: 'Properties', order: 4, collapsePriority: 10, collapsible: true, expandedWidth: 200, collapsedWidth: 80 },
		];

		// All fit (sum = 2270 + 20 chrome = 2290)
		assert.deepStrictEqual([...computeCollapsedRibbonGroups(groups, 2300, 20)], []);

		// Properties (200->80 saves 120 -> 2170) + Layers (420->80 saves 340 -> 1830) needed to fit 1900; non-collapsible Workflow skipped
		assert.deepStrictEqual([...computeCollapsedRibbonGroups(groups, 1900, 20)], ['Properties', 'Layers']);

		// Tight width collapses Properties, Layers, Modify (1830 - 620 = 1210)
		assert.deepStrictEqual([...computeCollapsedRibbonGroups(groups, 1300, 20)], ['Properties', 'Layers', 'Modify']);
	});

	test('RibbonSelectModel manages items, selection, headings, disabled state, and visibility', () => {
		const store = new DisposableStore();
		try {
			const events: string[] = [];
			let changes = 0;
			const select = store.add(new RibbonSelectModel({
				id: 'test.select',
				ariaLabel: 'Story',
				label: 'Story',
				items: [
					{ id: 'h1', label: 'Group', isHeading: true },
					{ id: 's1', label: 'Story 1' },
					{ id: 's2', label: 'Story 2', disabled: true },
					{ id: 's3', label: 'Story 3' },
				],
			}));
			store.add(select.onDidChange(() => { changes++; }));
			store.add(select.onDidSelect(e => events.push(`${e.id}@${e.index}`)));

			assert.strictEqual(select.selectedId, 's1');
			assert.strictEqual(select.selectedIndex, 1);

			select.select('h1', true);
			select.select('s2', true);
			assert.strictEqual(select.selectedId, 's1');
			assert.deepStrictEqual(events, []);

			select.select(3, true);
			assert.strictEqual(select.selectedId, 's3');
			assert.deepStrictEqual(events, ['s3@3']);

			select.disabled = true;
			select.select('s1', true);
			assert.strictEqual(select.selectedId, 's3');

			// Programmatic sync via setter works silently even while disabled.
			select.selectedId = 's1';
			assert.strictEqual(select.selectedId, 's1');
			assert.deepStrictEqual(events, ['s3@3']);

			select.visible = false;
			assert.strictEqual(select.visible, false);
			select.setItems([{ id: 'a', label: 'A' }, { id: 'b', label: 'B' }], 'b');
			assert.strictEqual(select.selectedId, 'b');
			assert.ok(changes >= 4);
		} finally {
			store.dispose();
		}
	});

	test('RibbonSegmentedModel, RibbonToggleModel, and RibbonSliderModel sync state and fire user events', () => {
		const store = new DisposableStore();
		try {
			const segEvents: string[] = [];
			const seg = store.add(new RibbonSegmentedModel({
				id: 'test.seg',
				ariaLabel: 'View',
				items: [
					{ id: 'plan', label: 'Plan' },
					{ id: '3d', label: '3D' },
				],
				selectedId: 'plan',
			}));
			store.add(seg.onDidSelect(id => segEvents.push(id)));
			seg.setItemDisabled('3d', true);
			seg.select('3d', true);
			assert.strictEqual(seg.selectedId, 'plan');
			seg.setItemDisabled('3d', false);
			seg.select('3d', true);
			assert.strictEqual(seg.selectedId, '3d');
			seg.disabled = true;
			seg.selectedId = undefined;
			assert.strictEqual(seg.selectedId, undefined);
			assert.deepStrictEqual(segEvents, ['3d']);

			const toggleEvents: boolean[] = [];
			const toggle = store.add(new RibbonToggleModel({ id: 'test.toggle', label: 'Labels', checked: false }));
			store.add(toggle.onDidToggle(val => toggleEvents.push(val)));
			toggle.setChecked(true, true);
			toggle.disabled = true;
			toggle.setChecked(false, true);
			assert.strictEqual(toggle.checked, true);
			toggle.checked = false;
			assert.strictEqual(toggle.checked, false);
			assert.deepStrictEqual(toggleEvents, [true]);

			const sliderValues: number[] = [];
			const slider = store.add(new RibbonSliderModel({ id: 'test.slider', label: 'Scale', ariaLabel: 'Scale', min: -2, max: 4, step: 0.5, value: 0, resetValue: 0 }));
			store.add(slider.onDidChangeValue(v => sliderValues.push(v)));
			slider.setValue(10, true);
			assert.strictEqual(slider.value, 4);
			slider.value = -5;
			assert.strictEqual(slider.value, -2);
			slider.setRange(0, 10, 1);
			slider.value = 3;
			assert.strictEqual(slider.value, 3);
			assert.deepStrictEqual(sliderValues, [4]);
		} finally {
			store.dispose();
		}
	});

	test('Ribbon control helpers compute visibility, collapse actions, dedupe editor actions, and resolve target tab', () => {
		const store = new DisposableStore();
		try {
			const select = store.add(new RibbonSelectModel({
				id: 'test.collapse.select',
				ariaLabel: 'Result',
				label: 'Result',
				items: [
					{ id: 'h', label: 'Static', isHeading: true },
					{ id: 'dl', label: 'Dead' },
					{ id: 'll', label: 'Live' },
				],
				selectedId: 'dl',
			}));
			const toggle = store.add(new RibbonToggleModel({ id: 'test.collapse.toggle', label: 'Labels', icon: Codicon.tag, checked: true }));
			const hidden = store.add(new RibbonToggleModel({ id: 'test.collapse.hidden', label: 'Hidden', visible: false }));
			const slider = store.add(new RibbonSliderModel({ id: 'test.collapse.slider', label: 'Scale', ariaLabel: 'Scale', min: -1, max: 2, value: 0, resetValue: 0, valueText: '1x' }));
			const row = store.add(new RibbonInlineRowControl({ id: 'test.collapse.row', controls: [toggle, hidden] }));

			assert.strictEqual(hasVisibleControls([hidden]), false);
			assert.strictEqual(hasVisibleControls([row]), true);
			assert.strictEqual(controlVisibilitySignature([select, row, slider]), '1,1(1,0),1');

			const collapsed = collectControlCollapsedActions([select, row, slider], store);
			assert.strictEqual(collapsed.length, 3);
			assert.ok(collapsed[0] instanceof SubmenuAction);
			assert.strictEqual(collapsed[1].id, 'test.collapse.toggle');
			assert.ok(collapsed[2] instanceof SubmenuAction);

			const a1 = store.add(new Action('cmd.keep', 'Keep'));
			const a2 = store.add(new Action('cmd.dup', 'Dup'));
			const a3 = store.add(new Action('cmd.sec', 'Secondary'));
			const deduped = dedupeEditorFrameActions(
				[a2, new Separator(), a1],
				[new Separator(), a2, new Separator(), a3, new Separator()],
				new Set(['cmd.dup']),
			);
			assert.deepStrictEqual(deduped.primary.map(a => a.id), ['cmd.keep']);
			assert.deepStrictEqual(deduped.secondary.map(a => a.id), ['cmd.sec']);

			const femTabs = visibleTabsOfSaengine(contextFor({
				[ActiveEditorContext.key]: SAENGINE_EDITOR_IDS.femModel,
				[SAENGINE_SUB_VIEW_CONTEXT]: 'fem.model',
			}));
			assert.strictEqual(resolveEditorToolbarTargetTab(femTabs), 'analyze');
			const overviewTabs = visibleTabsOfSaengine(contextFor({ [ActiveEditorContext.key]: SAENGINE_EDITOR_IDS.overview }));
			assert.strictEqual(resolveEditorToolbarTargetTab(overviewTabs), 'project');
		} finally {
			store.dispose();
		}
	});
});
