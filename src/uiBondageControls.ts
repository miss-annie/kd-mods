/**
 * KDAnnieMods - HUD Interaction Controls for Interruptible Player Bondage
 *
 * Draws the main HUD Auto-Bondage quick toggle above the bottom-right Action Bar
 * and the floating Active-Bondage Control Strip whenever a player channel exists.
 */

import { AnnieConfig } from './config';
import { getProficiencyBonus } from './dice';
import {
	cycleSelectedPlayerChannel,
	getDisplayRestraintName,
	getPlayerChannels,
	getPrimaryPlayerChannel,
	isAutoBondageEnabled,
	pausePlayerChannel,
	resumePlayerChannel,
	stopPlayerChannel,
	toggleAutoBondage
} from './playerBondage';
import { findLivingEnemyById, findWornItem, getActiveChannels } from './progressiveBondage';
import { getAnnieSkills } from './skills';
import { BondageChannel } from './types';
import { BondageReadinessLevel, getEnemyBondageReadiness } from './vulnerability';
import { getEnemyDisplayName } from './displayNames';

function canUseHudControls(): boolean {
	return typeof KinkyDungeonControlsEnabled !== 'function' || KinkyDungeonControlsEnabled();
}

function getStageDisplayText(channel: BondageChannel): string {
	const name =
		channel.stage === 'apply' ? 'Stage 1: Fitting' :
		channel.stage === 'tighten' ? 'Stage 2: Tightening' :
		channel.stage === 'lock' ? 'Stage 3: Locking' :
		'Completed';
	return `${name} (${channel.stageProgress}/${Math.max(1, channel.stageMaxProgress)})`;
}

function getChannelTargetLabel(channel: BondageChannel): string {
	if (channel.isSelfBondage) return 'Self';
	if (channel.targetId >= 0 && typeof KDLookupID === 'function') {
		const target = KDLookupID(channel.targetId);
		if (target) return getEnemyDisplayName(target, 'Target');
	}
	if (typeof KinkyDungeonEntities !== 'undefined' && Array.isArray(KinkyDungeonEntities)) {
		const found = KinkyDungeonEntities.find(e => e && e.id === channel.targetId);
		if (found) return getEnemyDisplayName(found, 'Target');
	}
	return 'Target';
}

function drawSafeTooltip(text: string, dir = 'right'): any {
	if (typeof KDButtonTooltip === 'function') {
		return KDButtonTooltip(text, undefined, dir);
	}
	return undefined;
}

function getHotkeyBinding(action: keyof typeof AnnieConfig.ui.hotkeys): { hotkey?: string; hotkeyPress?: string } {
	if (!AnnieConfig.ui.hotkeysEnabled) return {};
	const key = AnnieConfig.ui.hotkeys[action];
	return key ? { hotkey: key, hotkeyPress: key } : {};
}

function getHotkeyHint(action: keyof typeof AnnieConfig.ui.hotkeys): string {
	if (!AnnieConfig.ui.hotkeysEnabled) return '';
	return ` [${AnnieConfig.ui.hotkeys[action]}]`;
}

function drawPanelBox(idPrefix: string, x: number, y: number, w: number, h: number, fillColor: string, borderColor: string): void {
	if (typeof kdcanvas === 'undefined' || typeof kdpixisprites === 'undefined') return;
	if (typeof FillRectKD === 'function') {
		FillRectKD(kdcanvas, kdpixisprites, `${idPrefix}Bg`, {
			Left: x, Top: y, Width: w, Height: h,
			Color: fillColor, alpha: 0.92, zIndex: 115, blockControl: true
		});
	}
	if (typeof DrawRectKD === 'function') {
		DrawRectKD(kdcanvas, kdpixisprites, `${idPrefix}Border`, {
			Left: x, Top: y, Width: w, Height: h,
			Color: borderColor, alpha: 0.95, LineWidth: 2, zIndex: 116, blockControl: true
		});
	}
}

function drawProgressBar(idPrefix: string, x: number, y: number, w: number, pct: number, barColor: string, stepArg?: any): void {
	const clamped = Math.max(0, Math.min(100, pct));
	if (typeof KinkyDungeonBarTo === 'function' && typeof kdcanvas !== 'undefined') {
		KinkyDungeonBarTo(
			kdcanvas, x, y, w, 12, clamped, barColor, '#222836',
			undefined, undefined, stepArg, '#182030', barColor
		);
	} else if (typeof FillRectKD === 'function' && typeof kdcanvas !== 'undefined' && typeof kdpixisprites !== 'undefined') {
		FillRectKD(kdcanvas, kdpixisprites, `${idPrefix}BarBg`, {
			Left: x, Top: y, Width: w, Height: 12, Color: '#222836', alpha: 1.0, zIndex: 118
		});
		FillRectKD(kdcanvas, kdpixisprites, `${idPrefix}BarFill`, {
			Left: x, Top: y, Width: Math.round((w * clamped) / 100), Height: 12, Color: barColor, alpha: 1.0, zIndex: 119
		});
	}
}

function drawChannelProgressBar(idPrefix: string, x: number, y: number, w: number, barColor: string, channel: BondageChannel): void {
	const maxTurns = Math.max(1, channel.stageMaxProgress);
	const pct = (channel.stageProgress / maxTurns) * 100;
	const steps = typeof KDSteps === 'function' ? KDSteps(channel.stageProgress, 1 / maxTurns) : undefined;
	drawProgressBar(idPrefix, x, y, w, pct, barColor, steps);
}

function getReadinessPalette(level: BondageReadinessLevel): { border: string; text: string; fill: string } {
	if (level === 'helpless') return { border: '#55ff88', text: '#b8ffc4', fill: '#0f2016' };
	if (level === 'vulnerable') return { border: '#ffaa44', text: '#ffe3a8', fill: '#1f170e' };
	return { border: '#ff5555', text: '#ffb8b8', fill: '#201014' };
}

function resolveRestrainingEnemy(id?: number): any | null {
	const targetId = typeof id === 'number' ? id : (typeof KDCurrentRestrainingTarget === 'number' ? KDCurrentRestrainingTarget : 0);
	if (!targetId) return null;
	if (typeof KDGetGlobalEntity === 'function') {
		const ent = KDGetGlobalEntity(targetId);
		if (ent) return ent;
	}
	return findLivingEnemyById(targetId);
}

function isAimingBondageSpell(): boolean {
	const spell = (typeof KinkyDungeonTargetingSpell !== 'undefined' && KinkyDungeonTargetingSpell)
		|| (typeof KDTargetingSpell !== 'undefined' && KDTargetingSpell);
	return Boolean(spell && spell.name === 'Bondage');
}

function getContextualHudTarget(player: any): any | null {
	if (!player || typeof KinkyDungeonEntities === 'undefined' || !Array.isArray(KinkyDungeonEntities)) return null;
	const targetId = typeof KDGameData !== 'undefined' ? KDGameData?.BondageTarget : undefined;
	if (typeof targetId === 'number' && targetId > 0) {
		const explicit = findLivingEnemyById(targetId);
		if (explicit) {
			const d = Math.max(Math.abs(explicit.x - player.x), Math.abs(explicit.y - player.y));
			if (d <= 2.5) return explicit;
		}
	}

	const isAimingBondage = isAimingBondageSpell();
	const range = isAimingBondage ? 5.5 : 1.5;
	let best: { enemy: any; rank: number; hp: number } | null = null;
	for (const e of KinkyDungeonEntities) {
		if (!e || e.player || (e.hp !== undefined && e.hp <= 0)) continue;
		const d = Math.max(Math.abs(e.x - player.x), Math.abs(e.y - player.y));
		if (d > range) continue;
		const r = getEnemyBondageReadiness(e, player);
		if (!r.canTie && !isAimingBondage) continue;
		const rank = r.level === 'helpless' ? 3 : (r.level === 'vulnerable' ? 2 : 1);
		if (!best || rank > best.rank || (rank === best.rank && r.hpRatio < best.hp)) {
			best = { enemy: e, rank, hp: r.hpRatio };
		}
	}
	return best ? best.enemy : null;
}

/**
 * Draws a target vulnerability & tie-readiness card on Kinky Dungeon's Bondage Screen.
 */
export function drawBondageScreenVulnerabilityCard(targetId?: number): void {
	if (typeof DrawTextFitKD !== 'function') return;
	const enemy = resolveRestrainingEnemy(targetId);
	if (!enemy) return;

	const player = typeof KinkyDungeonPlayerEntity !== 'undefined' ? KinkyDungeonPlayerEntity : null;
	const readiness = getEnemyBondageReadiness(enemy, player);
	const palette = getReadinessPalette(readiness.level);
	const binderDC = AnnieConfig.bondage.victimEscapeBaseDC + getProficiencyBonus(getAnnieSkills().bondageLevel);
	const enemyLabel = getEnemyDisplayName(enemy, 'Target');
	const hpPct = Math.round(readiness.hpRatio * 100);
	const vulnPct = Math.round(readiness.vulnScore * 100);

	const x = 515;
	const y = 66;
	const w = 460;
	const h = 74;

	drawPanelBox('annieBondageTargetVuln', x, y, w, h, palette.fill, palette.border);
	DrawTextFitKD(
		`${enemyLabel}: ${readiness.statusLabel}`,
		x + 12,
		y + 18,
		w - 24,
		palette.text,
		'#000000',
		18,
		'left',
		120
	);
	DrawTextFitKD(
		`HP ${hpPct}% | Vuln ${vulnPct}% | Bind DC ${binderDC} — ${readiness.hint}`,
		x + 12,
		y + 40,
		w - 24,
		'#ffffff',
		'#000000',
		14,
		'left',
		120
	);
	drawProgressBar('annieBondageTargetVuln', x + 12, y + 51, w - 24, (readiness.vulnScore / 0.85) * 100, palette.border);
}

/**
 * Draws a compact vulnerability badge above active Game HUD strips when an adjacent/targeted enemy can be tied.
 */
export function drawTargetVulnerabilityHudBanner(): void {
	if (typeof DrawTextFitKD !== 'function') return;
	const player = typeof KinkyDungeonPlayerEntity !== 'undefined' ? KinkyDungeonPlayerEntity : null;
	const enemy = getContextualHudTarget(player);
	if (!enemy) return;

	const readiness = getEnemyBondageReadiness(enemy, player);
	const palette = getReadinessPalette(readiness.level);
	const binderDC = AnnieConfig.bondage.victimEscapeBaseDC + getProficiencyBonus(getAnnieSkills().bondageLevel);
	const enemyLabel = getEnemyDisplayName(enemy, 'Target');
	const hpPct = Math.round(readiness.hpRatio * 100);
	const vulnPct = Math.round(readiness.vulnScore * 100);
	const tag = readiness.level === 'helpless' ? 'HELPLESS' : (readiness.level === 'vulnerable' ? 'VULNERABLE' : 'GUARDED');

	const hasPlayerStrip = Boolean(getPrimaryPlayerChannel());
	const hasIncoming = getIncomingEnemyChannels().length > 0;
	const y = hasPlayerStrip
		? (hasIncoming ? 464 : 546)
		: (hasIncoming ? 624 : 716);
	const x = 1650;
	const w = 345;
	const h = 62;

	drawPanelBox('annieHudTargetVuln', x, y, w, h, palette.fill, palette.border);
	DrawTextFitKD(
		`${enemyLabel} [${tag}]`,
		x + 12,
		y + 16,
		w - 24,
		palette.text,
		'#000000',
		16,
		'left',
		120
	);
	DrawTextFitKD(
		`HP ${hpPct}% | Vuln ${vulnPct}% | Bind DC ${binderDC}`,
		x + 12,
		y + 35,
		w - 24,
		'#ffffff',
		'#000000',
		14,
		'left',
		120
	);
	drawProgressBar('annieHudTargetVuln', x + 12, y + 43, w - 24, (readiness.vulnScore / 0.85) * 100, palette.border);
}

/**
 * Draws an on-tile tie-readiness highlight around adjacent/targeted tieable enemies on the dungeon map.
 */
export function drawEnemyMapVulnerabilityHighlights(canvasOffsetX: number, canvasOffsetY: number, camX: number, camY: number): void {
	if (typeof KinkyDungeonEntities === 'undefined' || !Array.isArray(KinkyDungeonEntities)) return;
	const grid = typeof KinkyDungeonGridSizeDisplay === 'number' ? KinkyDungeonGridSizeDisplay : 72;
	const gridW = typeof KinkyDungeonGridWidthDisplay === 'number' ? KinkyDungeonGridWidthDisplay : 20;
	const gridH = typeof KinkyDungeonGridHeightDisplay === 'number' ? KinkyDungeonGridHeightDisplay : 14;
	const player = typeof KinkyDungeonPlayerEntity !== 'undefined' ? KinkyDungeonPlayerEntity : null;
	if (!player) return;

	const isAimingBondage = isAimingBondageSpell();

	for (const enemy of KinkyDungeonEntities) {
		if (!enemy || enemy.player || (enemy.hp !== undefined && enemy.hp <= 0)) continue;
		const dist = Math.max(Math.abs(enemy.x - player.x), Math.abs(enemy.y - player.y));
		const isBondageTarget = typeof KDGameData !== 'undefined' && enemy.id === KDGameData?.BondageTarget;
		if (!isBondageTarget && !isAimingBondage && dist > 1.5) continue;
		if (enemy.x < camX || enemy.y < camY || enemy.x >= camX + gridW || enemy.y >= camY + gridH) continue;
		if (typeof KinkyDungeonVisionGet === 'function' && KinkyDungeonVisionGet(enemy.x, enemy.y) <= 0) continue;

		const readiness = getEnemyBondageReadiness(enemy, player);
		if (!readiness.canTie) continue;

		const palette = getReadinessPalette(readiness.level);
		const xx = typeof enemy.visual_x === 'number' ? enemy.visual_x : enemy.x;
		const yy = typeof enemy.visual_y === 'number' ? enemy.visual_y : enemy.y;
		const screenX = canvasOffsetX + (xx - camX) * grid;
		const screenY = canvasOffsetY + (yy - camY) * grid;

		if (typeof DrawRectKD === 'function' && typeof kdcanvas !== 'undefined' && typeof kdpixisprites !== 'undefined') {
			DrawRectKD(kdcanvas, kdpixisprites, `annieTieHighlight_${enemy.id}`, {
				Left: screenX + 2,
				Top: screenY + 2,
				Width: grid - 4,
				Height: grid - 4,
				Color: palette.border,
				alpha: 0.9,
				LineWidth: 3,
				zIndex: 21
			});
		}
		if (typeof DrawTextFitKD === 'function') {
			const label = readiness.level === 'helpless' ? 'TIE OK' : `VULN ${Math.round(readiness.vulnScore * 100)}%`;
			DrawTextFitKD(label, screenX + grid / 2, screenY + grid - 8, grid + 10, palette.text, '#000000', 13, 'center', 23);
		}
	}
}

export function getIncomingEnemyChannels(): BondageChannel[] {
	const channels = getActiveChannels();
	for (const key of Object.keys(channels)) {
		const ch = channels[key];
		if (!ch || ch.attackerId === -1) continue;
		if (ch.source === 'living') {
			if (!findWornItem(ch.restraintName)) {
				delete channels[key];
			}
		} else if (!findLivingEnemyById(ch.attackerId)) {
			delete channels[key];
		}
	}

	const stageOrder: Record<string, number> = { lock: 0, tighten: 1, apply: 2 };
	return Object.values(channels)
		.filter(c => c && c.attackerId !== -1 && c.stage !== 'completed')
		.sort((a, b) => {
			if (!!a.paused !== !!b.paused) return a.paused ? 1 : -1;
			const sa = stageOrder[a.stage] ?? 9;
			const sb = stageOrder[b.stage] ?? 9;
			if (sa !== sb) return sa - sb;
			return (b.stageProgress / Math.max(1, b.stageMaxProgress)) - (a.stageProgress / Math.max(1, a.stageMaxProgress));
		});
}

function getIncomingSourceLabel(ch: BondageChannel): string {
	if (ch.source === 'living') {
		return ch.livingName || 'Living Restraint';
	}
	return getEnemyDisplayName(findLivingEnemyById(ch.attackerId), 'Attacker');
}

/**
 * Draws the compact 1-click Auto-Bondage quick toggle docked cleanly beside switchWeapon above the Action Bar.
 */
export function drawAutoBondageQuickToggle(): void {
	if (typeof DrawButtonKDEx !== 'function') return;

	const x = 1650;
	const y = 790;
	const w = 64;
	const h = 60;
	const enabled = isAutoBondageEnabled();

	const fillColor = enabled ? '#1d4728' : '#283540';
	const borderColor = enabled ? '#4fd658' : '#8899aa';
	const textColor = enabled ? '#b8ffc4' : '#cccccc';
	const toggleHint = getHotkeyHint('toggleAuto');
	const tooltipText = (enabled
		? 'Auto-Bondage: ON — Automatically continues your bondage turns until done, paused, stopped, or target breaks free.'
		: 'Auto-Bondage: OFF — Click to advance bondage turns manually step-by-step.') + toggleHint;

	if (typeof DrawRectKD === 'function' && typeof kdcanvas !== 'undefined' && typeof kdpixisprites !== 'undefined') {
		DrawRectKD(kdcanvas, kdpixisprites, 'annieAutoBondageBorder', {
			Left: x,
			Top: y,
			Width: w,
			Height: h,
			Color: borderColor,
			alpha: 0.9,
			LineWidth: 2,
			zIndex: 118,
			blockControl: true
		});
	}

	DrawButtonKDEx(
		'AnnieAutoBondageToggle',
		() => {
			if (!canUseHudControls()) return false;
			toggleAutoBondage();
			return true;
		},
		true,
		x,
		y,
		w,
		h,
		enabled ? 'AUTO\nON' : 'AUTO\nOFF',
		textColor,
		undefined,
		undefined,
		false,
		true,
		fillColor,
		15,
		false,
		{
			zIndex: 120,
			centered: true,
			centerText: true,
			alpha: 0.95,
			...getHotkeyBinding('toggleAuto')
		},
		drawSafeTooltip(tooltipText, 'right')
	);
}

/**
 * Draws the floating Active-Bondage Control Strip right above the Action Bar & Weapon Swap.
 */
export function drawFloatingBondageControlStrip(): void {
	if (typeof DrawButtonKDEx !== 'function' || typeof DrawTextFitKD !== 'function') return;

	const channels = getPlayerChannels();
	const channel = getPrimaryPlayerChannel();
	if (!channel) return;

	const x = 1650;
	const y = 618;
	const w = 345;
	const h = 118;

	const borderColor = channel.paused ? '#88aaff' : '#ffaa00';
	const fillColor = '#101520';
	const barColor = channel.paused ? '#6699ff' : '#ffaa00';

	drawPanelBox('annieBondageStrip', x, y, w, h, fillColor, borderColor);

	const restraintLabel = getDisplayRestraintName(channel.restraintName);
	const targetLabel = getChannelTargetLabel(channel);
	const stateTag = channel.paused ? '[PAUSED]' : (isAutoBondageEnabled() ? '[AUTO]' : '[STEP]');

	DrawTextFitKD(
		`${targetLabel}: ${restraintLabel} ${stateTag}`,
		x + 12,
		y + 18,
		channels.length > 1 ? w - 78 : w - 24,
		channel.paused ? '#b8d4ff' : '#ffe3a8',
		'#000000',
		18,
		'left',
		120
	);

	// Optional switcher if multiple player channels exist cleanly
	if (channels.length > 1) {
		DrawButtonKDEx(
			'AnnieBondagePrev',
			() => {
				if (!canUseHudControls()) return false;
				cycleSelectedPlayerChannel(-1);
				return true;
			},
			true,
			x + w - 58,
			y + 6,
			24,
			22,
			'<',
			'#ffffff',
			undefined,
			undefined,
			false,
			false,
			'#222a3a',
			15,
			false,
			{ zIndex: 125, centered: true, centerText: true }
		);
		DrawButtonKDEx(
			'AnnieBondageNext',
			() => {
				if (!canUseHudControls()) return false;
				cycleSelectedPlayerChannel(1);
				return true;
			},
			true,
			x + w - 31,
			y + 6,
			24,
			22,
			'>',
			'#ffffff',
			undefined,
			undefined,
			false,
			false,
			'#222a3a',
			15,
			false,
			{ zIndex: 125, centered: true, centerText: true }
		);
	}

	// Stage label + Progress bar
	DrawTextFitKD(
		getStageDisplayText(channel),
		x + 12,
		y + 42,
		w - 24,
		'#ffffff',
		'#000000',
		16,
		'left',
		120
	);

	drawChannelProgressBar('annieBondage', x + 12, y + 53, w - 24, barColor, channel);

	// Control Buttons: Continue/Resume | Pause | Stop
	const btnY = y + 74;
	const btnH = 34;
	const btnW = 102;
	const gap = 8;

	const continueLabel = channel.paused ? 'Resume' : 'Continue';
	const continueTip = (channel.paused
		? 'Resume this paused bondage stage and advance 1 turn.'
		: 'Invest 1 turn into the current bondage stage.') + getHotkeyHint('continue');

	DrawButtonKDEx(
		'AnnieBondageContinue',
		() => {
			if (!canUseHudControls()) return false;
			resumePlayerChannel(channel.channelId, true);
			return true;
		},
		true,
		x + 12,
		btnY,
		btnW,
		btnH,
		continueLabel,
		'#ffffff',
		undefined,
		undefined,
		false,
		false,
		'#254d32',
		16,
		false,
		{ zIndex: 125, centered: true, centerText: true, ...getHotkeyBinding('continue') },
		drawSafeTooltip(continueTip, 'right')
	);

	const pauseTip = (channel.paused
		? 'Channel is already paused — you may act freely and Resume whenever ready.'
		: 'Pause this bondage stage without losing progress so you can pick another action.') + getHotkeyHint('pause');

	DrawButtonKDEx(
		'AnnieBondagePause',
		() => {
			if (!canUseHudControls() || channel.paused) return false;
			pausePlayerChannel(channel.channelId);
			return true;
		},
		!channel.paused,
		x + 12 + btnW + gap,
		btnY,
		btnW,
		btnH,
		channel.paused ? 'Paused' : 'Pause',
		channel.paused ? '#8899aa' : '#ffe3a8',
		undefined,
		undefined,
		channel.paused,
		false,
		channel.paused ? '#222836' : '#4a3d20',
		16,
		false,
		{ zIndex: 125, centered: true, centerText: true, ...getHotkeyBinding('pause') },
		drawSafeTooltip(pauseTip, 'right')
	);

	const stopTip = (
		channel.stage === 'apply'
			? 'Stop and abort before fastening the restraint.'
			: channel.stage === 'tighten'
				? 'Stop cinching here — keeps the restraint fitted loosely & unlocked.'
				: 'Stop locking — leaves the restraint fitted without locking it.'
	) + getHotkeyHint('stop');

	DrawButtonKDEx(
		'AnnieBondageStop',
		() => {
			if (!canUseHudControls()) return false;
			stopPlayerChannel(channel.channelId, 'player_stop');
			return true;
		},
		true,
		x + 12 + (btnW + gap) * 2,
		btnY,
		btnW,
		btnH,
		'Stop',
		'#ffd0d0',
		undefined,
		undefined,
		false,
		false,
		'#5e2424',
		16,
		false,
		{ zIndex: 125, centered: true, centerText: true, ...getHotkeyBinding('stop') },
		drawSafeTooltip(stopTip, 'right')
	);
}

/**
 * Renders a compact HUD warning card whenever an enemy or guard is actively fitting/tightening/locking restraints on Annie.
 */
export function drawIncomingBondageBanner(): void {
	if (typeof DrawTextFitKD !== 'function') return;
	const incoming = getIncomingEnemyChannels();
	if (incoming.length === 0) return;

	const ch = incoming[0];
	const x = 1650;
	const y = getPrimaryPlayerChannel() ? 536 : 696;
	const w = 345;
	const h = 74;

	const borderColor = ch.paused ? '#ffaa44' : '#ff5555';
	const barColor = ch.paused ? '#ffaa44' : '#ff5555';
	drawPanelBox('annieIncomingBondage', x, y, w, h, '#1b1116', borderColor);

	const attackerLabel = getIncomingSourceLabel(ch);
	const restraintLabel = getDisplayRestraintName(ch.restraintName);
	const moreTag = incoming.length > 1 ? ` (+${incoming.length - 1})` : '';
	const statusTag = ch.paused ? ' [PAUSED]' : '';

	DrawTextFitKD(
		`${attackerLabel}: ${restraintLabel}${statusTag}${moreTag}`,
		x + 12,
		y + 18,
		w - 24,
		ch.paused ? '#ffd899' : '#ffb8b8',
		'#000000',
		17,
		'left',
		120
	);

	DrawTextFitKD(
		getStageDisplayText(ch),
		x + 12,
		y + 40,
		w - 24,
		'#ffffff',
		'#000000',
		15,
		'left',
		120
	);

	drawChannelProgressBar('annieIncoming', x + 12, y + 51, w - 24, barColor, ch);
}

/**
 * Injects an active bondage status badge into KD's buff strip (drawBuffIcons) for quick Pause/Resume toggle.
 */
export function injectAnnieBondageBuffIcon(stats: Record<string, any>): void {
	if (!stats) return;
	const ch = getPrimaryPlayerChannel();
	if (ch) {
		const restraintName = getDisplayRestraintName(ch.restraintName);
		stats.annieActiveBondage = {
			text: `${getChannelTargetLabel(ch)}: ${restraintName} — ${getStageDisplayText(ch)}${ch.paused ? ' [PAUSED]' : ''} (Click to ${ch.paused ? 'Resume' : 'Pause'})`,
			count: `${ch.stageProgress}/${Math.max(1, ch.stageMaxProgress)}`,
			icon: 'boundHands',
			countcolor: ch.paused ? '#88aaff' : '#ffaa00',
			category: 'info',
			priority: 15,
			color: ch.paused ? '#88aaff' : '#ffaa00',
			bgcolor: '#181c28',
			click: 'AnnieBondageToggle',
			buffData: { channelId: ch.channelId }
		};
	}

	const incoming = getIncomingEnemyChannels();
	if (incoming.length > 0) {
		const primary = incoming[0];
		const summary = incoming
			.map((inc) => `${getIncomingSourceLabel(inc)}: ${getDisplayRestraintName(inc.restraintName)} (${getStageDisplayText(inc)}${inc.paused ? ', Paused' : ''})`)
			.join(' | ');
		stats.annieIncomingBondage = {
			text: `Incoming Bondage: ${summary}`,
			count: incoming.length > 1 ? `${incoming.length}x` : `${primary.stageProgress}/${Math.max(1, primary.stageMaxProgress)}`,
			icon: 'restraintblock',
			countcolor: primary.paused ? '#ffaa44' : '#ff5555',
			category: 'info',
			priority: 16,
			color: primary.paused ? '#ffaa44' : '#ff5555',
			bgcolor: '#281116'
		};
	}

	// Imminent Living Collar spread cue (<= 5 turns remaining and not Disenchanted)
	if (AnnieConfig.features.progressiveLivingRestraints && typeof KDItemDataQuery === 'function') {
		const player = typeof KinkyDungeonPlayerEntity !== 'undefined' ? KinkyDungeonPlayerEntity : null;
		const disenchanted = player && typeof KDEntityBuffedStat === 'function' && KDEntityBuffedStat(player, 'Disenchant') > 0;
		if (!disenchanted) {
			const dynList = typeof KinkyDungeonAllRestraintDynamic === 'function'
				? KinkyDungeonAllRestraintDynamic().map((entry: any) => entry?.item).filter(Boolean)
				: [];
			const wornList = dynList.length > 0
				? dynList
				: (typeof KinkyDungeonAllRestraint === 'function' ? KinkyDungeonAllRestraint() : []);

			let soonest: { name: string; remaining: number } | null = null;
			for (const item of wornList) {
				const def = typeof KDRestraint === 'function' ? (KDRestraint(item) || item) : item;
				const ev = Array.isArray(def?.events)
					? def.events.find((e: any) => e?.trigger === 'tick' && e?.type === 'livingRestraints')
					: null;
				if (!ev) continue;
				const timer = KDItemDataQuery(item, 'livingTimer') || 0;
				const freq = KDItemDataQuery(item, 'livingFreq') || ev.frequencyMax || 60;
				const remaining = Math.max(0, freq - timer);
				if (remaining <= 5 && (!soonest || remaining < soonest.remaining)) {
					soonest = { name: getDisplayRestraintName(item.name, def), remaining };
				}
			}

			if (soonest) {
				stats.annieCollarSpread = {
					text: `Living Collar (${soonest.name}) is stirring — spreads in ~${soonest.remaining} turn(s)! Remove collar or Disenchant to halt.`,
					count: soonest.remaining <= 0 ? '!' : `${soonest.remaining}t`,
					icon: 'restraintblock',
					countcolor: '#88ccff',
					category: 'info',
					priority: 16,
					color: '#88ccff',
					bgcolor: '#111c28'
				};
			}
		}
	}
}

function isBindingClassSpell(spell: any): boolean {
	if (!spell || spell.passive || spell.name === 'Bondage') return false;
	if (Array.isArray(spell.tags) && spell.tags.includes('binding')) return true;
	if ((spell.bind || 0) > 0 || (spell.bindEff || 0) > 0) return true;
	if (spell.damage && typeof KinkyDungeonBindingDamageTypes !== 'undefined' && Array.isArray(KinkyDungeonBindingDamageTypes)) {
		return KinkyDungeonBindingDamageTypes.includes(spell.damage);
	}
	return false;
}

function isBindingClassWeapon(weapon: any): boolean {
	if (!weapon) return false;
	if ((weapon.bind || 0) > 0 || (weapon.bindEff || 0) > 0) return true;
	if (weapon.type && typeof KinkyDungeonBindingDamageTypes !== 'undefined' && Array.isArray(KinkyDungeonBindingDamageTypes)) {
		return KinkyDungeonBindingDamageTypes.includes(weapon.type);
	}
	return false;
}

function getBindingSpellsOrdered(): any[] {
	if (typeof KinkyDungeonSpells === 'undefined' || !Array.isArray(KinkyDungeonSpells)) return [];
	const slottedSet = new Set<number>(
		typeof KinkyDungeonSpellChoices !== 'undefined' && Array.isArray(KinkyDungeonSpellChoices)
			? KinkyDungeonSpellChoices
			: []
	);
	const seen = new Set<string>();
	const matches: Array<{ spell: any; slotted: boolean }> = [];

	KinkyDungeonSpells.forEach((spell, idx) => {
		if (!isBindingClassSpell(spell) || seen.has(spell.name)) return;
		seen.add(spell.name);
		matches.push({ spell, slotted: slottedSet.has(idx) });
	});

	matches.sort((a, b) => {
		if (a.slotted !== b.slotted) return a.slotted ? -1 : 1;
		return (a.spell.manacost || 0) - (b.spell.manacost || 0);
	});
	return matches.slice(0, 4).map(m => m.spell);
}

function getDisplaySpellTitle(spell: any): string {
	const rawKey = `KinkyDungeonSpell${spell.name}`;
	if (typeof TextGet === 'function') {
		const loc = TextGet(rawKey);
		if (loc && loc !== rawKey) return loc;
	}
	return String(spell.name).replace(/([a-z])([A-Z])/g, '$1 $2');
}

function getQuickBindWeaponName(): string | null {
	if (typeof KinkyDungeonPlayerDamage !== 'undefined' && isBindingClassWeapon(KinkyDungeonPlayerDamage)) {
		return null; // Already wielding a binding weapon
	}
	if (typeof KDGameData === 'undefined' || !Array.isArray(KDGameData?.PreviousWeapon) || typeof KinkyDungeonWeapons === 'undefined') {
		return null;
	}
	const currentName = typeof KinkyDungeonPlayerWeapon !== 'undefined' ? KinkyDungeonPlayerWeapon : '';
	for (const wName of KDGameData.PreviousWeapon) {
		if (!wName || wName === 'Unarmed' || wName === currentName) continue;
		if (isBindingClassWeapon(KinkyDungeonWeapons[wName])) return wName;
	}
	return null;
}

/**
 * Injects binding-class spells and quick-draw binding weapons into KD's right-click Game context menu.
 */
export function injectRightClickBindingAttacks(menu: any): void {
	if (!AnnieConfig.features.rightClickBindAttacks || !menu || !Array.isArray(menu.options)) return;
	if (typeof KinkyDungeonTargetX !== 'number' || typeof KinkyDungeonTargetY !== 'number') return;

	const entity = typeof KinkyDungeonEntityAt === 'function'
		? KinkyDungeonEntityAt(KinkyDungeonTargetX, KinkyDungeonTargetY)
		: (typeof KinkyDungeonEntities !== 'undefined'
			? KinkyDungeonEntities.find(e => e && e.x === KinkyDungeonTargetX && e.y === KinkyDungeonTargetY)
			: null);

	if (!entity || entity.player || (entity.hp !== undefined && entity.hp <= 0)) return;
	if (typeof KinkyDungeonVisionGet === 'function' && KinkyDungeonVisionGet(entity.x, entity.y) <= 0) return;
	if (typeof KDCanSeeEnemy === 'function' && !KDCanSeeEnemy(entity)) return;
	if (typeof KDAllied === 'function' && KDAllied(entity)) return;

	const player = typeof KinkyDungeonPlayerEntity !== 'undefined' ? KinkyDungeonPlayerEntity : null;
	if (!player) return;
	menu.optionText ??= {};
	menu.optionImages ??= {};
	menu.optionGrey ??= {};
	menu.optionColor ??= {};
	menu.optionActions ??= {};
	const dist = Math.max(Math.abs(entity.x - player.x), Math.abs(entity.y - player.y));

	const addedKeys: string[] = [];

	for (const sp of getBindingSpellsOrdered()) {
		const key = `AnnieBindSpell_${sp.name}`;
		if (menu.options.includes(key)) continue;

		const rng = typeof KDGetSpellRange === 'function' ? KDGetSpellRange(sp) : (sp.range || 1.5);
		const manaCost = typeof KinkyDungeonGetManaCost === 'function' ? KinkyDungeonGetManaCost(sp) : (sp.manacost || 0);
		const inRange = dist <= rng;
		const hasMana = typeof KinkyDungeonHasMana === 'function' ? KinkyDungeonHasMana(manaCost) : true;
		const title = getDisplaySpellTitle(sp);
		const costTag = manaCost > 0 ? ` (${Math.round(manaCost * 10)} MP)` : '';
		const statusTag = !inRange ? ' [OOR]' : (!hasMana ? ' [No MP]' : '');

		menu.options.push(key);
		menu.optionText[key] = `Bind: ${title}${costTag}${statusTag}`;
		menu.optionImages[key] = 'Truss';
		menu.optionGrey[key] = !inRange || !hasMana;
		if (inRange && hasMana) {
			menu.optionColor[key] = '#e7a1ff';
		}
		menu.optionActions[key] = () => {
			if (!inRange || !hasMana) return;
			if (typeof KDCancelAutoWait === 'function') KDCancelAutoWait();
			if (typeof KDContextMenu !== 'undefined') KDContextMenu = false;
			if (typeof KDSendInput === 'function') {
				KDSendInput('tryCastSpell', {
					tx: entity.x,
					ty: entity.y,
					spell: sp,
					spellname: sp.name,
					enemy: undefined,
					player: typeof KDPlayer === 'function' ? KDPlayer() : player,
					bullet: undefined
				});
			}
		};
		addedKeys.push(key);
	}

	const quickBindWep = getQuickBindWeaponName();
	if (quickBindWep && !menu.options.includes('AnnieSwitchBindWeapon')) {
		const key = 'AnnieSwitchBindWeapon';
		const rawWepKey = `KinkyDungeonInventoryItem${quickBindWep}`;
		const wepLabel = typeof TextGet === 'function' && TextGet(rawWepKey) !== rawWepKey ? TextGet(rawWepKey) : quickBindWep;
		menu.options.push(key);
		menu.optionText[key] = `Equip Bind: ${wepLabel}`;
		menu.optionImages[key] = 'Capture';
		menu.optionColor[key] = '#ffaa44';
		menu.optionActions[key] = () => {
			if (typeof KDCancelAutoWait === 'function') KDCancelAutoWait();
			if (typeof KDContextMenu !== 'undefined') KDContextMenu = false;
			if (typeof KDSendInput === 'function') {
				KDSendInput('switchWeapon', { weapon: quickBindWep });
			}
		};
		addedKeys.push(key);
	}

	if (addedKeys.length > 0) {
		const noneIdx = menu.options.indexOf('None');
		if (noneIdx >= 0) menu.options.splice(noneIdx, 1);
	}
}

/**
 * Registers the HUD wrapper (KinkyDungeonDrawInterface) and KDBuffClick handler cleanly.
 */
export function registerBondageControlsUI(): void {
	if (typeof KinkyDungeonDrawInterface === 'function' && !(KinkyDungeonDrawInterface as any)._kdAnnieHudWrapped) {
		const origDrawInterface = KinkyDungeonDrawInterface;
		const wrappedHud = function(showControls: boolean): void {
			origDrawInterface.apply(this, arguments as any);
			const state = typeof KinkyDungeonDrawState !== 'undefined' ? KinkyDungeonDrawState : 'Game';
			if (state === 'Game') {
				drawAutoBondageQuickToggle();
				drawFloatingBondageControlStrip();
				drawIncomingBondageBanner();
				drawTargetVulnerabilityHudBanner();
			}
		};
		(wrappedHud as any)._kdAnnieHudWrapped = true;
		KinkyDungeonDrawInterface = wrappedHud;
	}

	if (typeof KinkyDungeonDrawBondage === 'function' && !(KinkyDungeonDrawBondage as any)._kdAnnieBondageWrapped) {
		const origDrawBondage = KinkyDungeonDrawBondage;
		const wrappedDrawBondage = function(_xOffset?: number): void {
			origDrawBondage.apply(this, arguments as any);
			drawBondageScreenVulnerabilityCard();
		};
		(wrappedDrawBondage as any)._kdAnnieBondageWrapped = true;
		KinkyDungeonDrawBondage = wrappedDrawBondage;
	}

	if (typeof KinkyDungeonDrawEnemiesHP === 'function' && !(KinkyDungeonDrawEnemiesHP as any)._kdAnnieEnemiesWrapped) {
		const origDrawEnemiesHP = KinkyDungeonDrawEnemiesHP;
		const wrappedDrawEnemiesHP = function(_delta: number, canvasOffsetX: number, canvasOffsetY: number, camX: number, camY: number): void {
			origDrawEnemiesHP.apply(this, arguments as any);
			drawEnemyMapVulnerabilityHighlights(canvasOffsetX, canvasOffsetY, camX, camY);
		};
		(wrappedDrawEnemiesHP as any)._kdAnnieEnemiesWrapped = true;
		KinkyDungeonDrawEnemiesHP = wrappedDrawEnemiesHP;
	}

	if (typeof KDGetContextActions !== 'undefined' && typeof KDGetContextActions.Game === 'function' && !(KDGetContextActions.Game as any)._kdAnnieWrapped) {
		const origContextGame = KDGetContextActions.Game;
		const wrappedContextGame = function(_draw: boolean, _mouseX: number, _mouseY: number, _data?: any): any {
			const result = origContextGame.apply(this, arguments as any);
			injectRightClickBindingAttacks(result);
			return result;
		};
		(wrappedContextGame as any)._kdAnnieWrapped = true;
		KDGetContextActions.Game = wrappedContextGame;
	}

	if (typeof KDBuffClick !== 'undefined' && !KDBuffClick.AnnieBondageToggle) {
		KDBuffClick.AnnieBondageToggle = (_buff, _entity, data) => {
			const channelId = data?.data?.channelId;
			const ch = getPlayerChannels().find(c => !channelId || c.channelId === channelId);
			if (!ch) return;
			if (ch.paused) {
				resumePlayerChannel(ch.channelId, true);
			} else {
				pausePlayerChannel(ch.channelId);
			}
		};
	}

	if (typeof KDEventMapGeneric !== 'undefined') {
		if (!KDEventMapGeneric.drawBuffIcons) {
			KDEventMapGeneric.drawBuffIcons = {};
		}
		if (!KDEventMapGeneric.drawBuffIcons.KDAnnieBondageBuff) {
			KDEventMapGeneric.drawBuffIcons.KDAnnieBondageBuff = (_e: string, data: any) => {
				if (data?.stats) {
					injectAnnieBondageBuffIcon(data.stats);
				}
			};
		}
	}
}
