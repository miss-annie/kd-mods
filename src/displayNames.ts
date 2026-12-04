/**
 * Shared human-readable display name helpers for Kinky Dungeon entities, restraints, and locks.
 * Resolves localized KD text keys first, falling back cleanly to humanized names so raw internal IDs
 * (e.g. "AnimChastity", "Red", "TrapBelt") never leak into the player Event Log or HUD.
 */

export function humanizeIdentifier(raw: string): string {
	if (!raw) return '';
	return raw
		.replace(/_/g, ' ')
		.replace(/([a-z])([A-Z])/g, '$1 $2')
		.replace(/([A-Z]+)([A-Z][a-z])/g, '$1 $2')
		.replace(/([a-zA-Z])(\d+)/g, '$1 $2')
		.replace(/\s+/g, ' ')
		.trim();
}

function tryTextGet(key: string): string | null {
	if (typeof TextGet !== 'function') return null;
	if (typeof HasText === 'function' && !HasText(key)) return null;
	const resolved = TextGet(key);
	if (!resolved || resolved === key || resolved === `MISSING_${key}`) return null;
	return resolved;
}

export function withIndefiniteArticle(phrase: string): string {
	const trimmed = phrase.trim();
	if (!trimmed) return 'a';
	const lower = trimmed.toLowerCase();
	if (/^(a|an|the)\s/.test(lower)) return trimmed;
	const useAn = /^[aeiou]/.test(lower) && !/^(uni|use|eu|one)/.test(lower);
	return `${useAn ? 'an' : 'a'} ${trimmed}`;
}

export function getEnemyDisplayName(enemy: any, fallback = 'Attacker'): string {
	if (!enemy) return fallback;
	if (typeof enemy === 'string') {
		return tryTextGet(`Name${enemy}`) || humanizeIdentifier(enemy) || fallback;
	}
	if (typeof enemy.CustomName === 'string' && enemy.CustomName.trim()) {
		return enemy.CustomName.trim();
	}
	const rawName: string | undefined = enemy.Enemy?.name || enemy.name;
	if (!rawName) return fallback;
	return tryTextGet(`Name${rawName}`) || humanizeIdentifier(rawName) || fallback;
}

export function getLockDisplayName(lockType: string): string {
	if (!lockType) return 'lock';
	const localized = tryTextGet(`Kinky${lockType}Lock`);
	if (localized) return localized;
	const humanized = humanizeIdentifier(lockType);
	if (/\block$/i.test(humanized)) return humanized;
	return `${humanized} Lock`;
}

export function resolveRestraintDef(restraintName: string, fallback?: any): any {
	if (typeof KinkyDungeonGetRestraintByName === 'function') {
		const res = KinkyDungeonGetRestraintByName(restraintName);
		if (res) return res;
	}
	if (typeof KDRestraintsByName !== 'undefined' && KDRestraintsByName[restraintName]) {
		return KDRestraintsByName[restraintName];
	}
	if (fallback && typeof KDRestraint === 'function') {
		const def = KDRestraint(fallback);
		if (def) return def;
	}
	return fallback || undefined;
}

export function getRestraintDisplayNameText(restraintName: string, def?: any): string {
	const resolved = def || resolveRestraintDef(restraintName);
	if (typeof KDGetRestraintName === 'function' && resolved) {
		const name = KDGetRestraintName(resolved);
		if (name) return name;
	}
	if (typeof KDGetItemNameString === 'function') {
		const name = KDGetItemNameString(restraintName);
		if (name && name !== restraintName) return name;
	}
	const localized = tryTextGet(`Restraint${restraintName}`);
	if (localized) return localized;
	return humanizeIdentifier(restraintName) || restraintName;
}
