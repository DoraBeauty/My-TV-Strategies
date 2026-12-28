import { appState } from './state.js';

function populateDatalist(datalistId, values) {
    const datalist = document.getElementById(datalistId);
    if (!datalist) return;

    datalist.innerHTML = '';
    const fragment = document.createDocumentFragment();
    values.forEach(val => {
        const opt = document.createElement('option');
        opt.value = val;
        fragment.appendChild(opt);
    });
    datalist.appendChild(fragment);
}

/**
 * Populate HTML5 datalists for location, visitingUnit, leader, and companions
 * from saved locations (陣地圖資庫) and historical trip records (most recent first).
 */
export function updateFormSuggestions() {
    const locationSet = new Set();
    const unitSet = new Set();
    const leaderSet = new Set();
    const companionSet = new Set();

    // 1. Saved locations from 陣地圖資庫 first (so saved map targets are easy to pick)
    (appState.currentLocations || []).forEach(loc => {
        const name = (loc && loc.name ? String(loc.name).trim() : '');
        if (name) locationSet.add(name);
    });

    // 2. Historical records sorted newest first
    const sortedRecords = [...(appState.currentRecords || [])].sort((a, b) => {
        const timeA = a.startTime ? new Date(a.startTime).getTime() : 0;
        const timeB = b.startTime ? new Date(b.startTime).getTime() : 0;
        return timeB - timeA;
    });

    sortedRecords.forEach(r => {
        const loc = r.location ? String(r.location).trim() : '';
        if (loc) locationSet.add(loc);

        const unit = r.visitingUnit ? String(r.visitingUnit).trim() : '';
        if (unit) unitSet.add(unit);

        const leader = r.leader ? String(r.leader).trim() : '';
        if (leader) leaderSet.add(leader);

        if (Array.isArray(r.companions)) {
            r.companions.forEach(c => {
                const name = c ? String(c).trim() : '';
                if (name) companionSet.add(name);
            });
        } else if (typeof r.companions === 'string' && r.companions.trim()) {
            r.companions.split(',').forEach(c => {
                const name = c.trim();
                if (name) companionSet.add(name);
            });
        }
    });

    populateDatalist('locationSuggestions', Array.from(locationSet));
    populateDatalist('visitingUnitSuggestions', Array.from(unitSet));
    populateDatalist('leaderSuggestions', Array.from(leaderSet));
    populateDatalist('companionSuggestions', Array.from(companionSet));
}

/**
 * Match a trip's location text against 陣地圖資庫 to enable one-tap navigation.
 */
export function findMatchingSavedLocation(locationText) {
    if (!locationText) return null;
    const normalized = String(locationText).trim().toLowerCase();
    if (!normalized) return null;

    const locations = appState.currentLocations || [];
    for (const loc of locations) {
        if (!loc || !loc.name || !loc.mapUrl) continue;
        if (String(loc.name).trim().toLowerCase() === normalized) {
            return loc;
        }
    }
    return null;
}
