import { appState, createDefaultSettings } from './state.js';
import { initEquipmentUI } from './equipment.js';
import { showToast } from './toast.js';

export const updateSettingsUI = () => {
    const settingHsrKm = document.getElementById('settingHsrKm');
    const settingHsrRoundTrip = document.getElementById('settingHsrRoundTrip');
    const settingHsrFee = document.getElementById('settingHsrFee');
    const settingBusKm = document.getElementById('settingBusKm');
    const settingBusRoundTrip = document.getElementById('settingBusRoundTrip');
    const settingBusFee = document.getElementById('settingBusFee');
    if (!settingHsrKm || !settingBusKm) return;

    const hsrKm = parseFloat(settingHsrKm.value) || 0;
    settingHsrRoundTrip.textContent = (hsrKm * 2).toFixed(1).replace(/\.0$/, '');
    settingHsrFee.textContent = Math.round(hsrKm * 2 * appState.userSettings.pricePerKm);

    const busKm = parseFloat(settingBusKm.value) || 0;
    settingBusRoundTrip.textContent = (busKm * 2).toFixed(1).replace(/\.0$/, '');
    settingBusFee.textContent = Math.round(busKm * 2 * appState.userSettings.pricePerKm);
};

export const loadSettings = async () => {
    appState.userSettings = createDefaultSettings();

    const current = window.firebaseData ? window.firebaseData.currentUser : appState.currentUser;
    const storageKey = (current && current.isGuest)
        ? 'userSettings_guest'
        : (current ? 'userSettings_' + current.uid : null);

    // 1. Try local storage for the specific user/guest first
    if (storageKey) {
        const localStr = localStorage.getItem(storageKey);
        if (localStr) {
            try {
                const parsed = JSON.parse(localStr);
                appState.userSettings = { ...appState.userSettings, ...parsed };
                if (!appState.userSettings.equipmentCatalog) {
                    appState.userSettings.equipmentCatalog = [];
                }
            } catch (e) {
                console.error('Failed to parse local settings');
            }
        }
    }

    // 2. Overwrite with Cloud Sync if logged in (not guest)
    if (current && !current.isGuest && window.firebaseData) {
        try {
            const { db, doc, getDoc } = window.firebaseData;
            const docSnap = await getDoc(doc(db, 'userSettings', current.uid));
            if (docSnap.exists()) {
                const cloudData = docSnap.data();
                appState.userSettings = { ...appState.userSettings, ...cloudData };
                if (!appState.userSettings.equipmentCatalog) {
                    appState.userSettings.equipmentCatalog = [];
                }
                if (storageKey) {
                    localStorage.setItem(storageKey, JSON.stringify(appState.userSettings));
                }
            }
        } catch (error) {
            console.error('Error loading settings from Firestore:', error);
        }
    }

    const settingHsrKm = document.getElementById('settingHsrKm');
    const settingBusKm = document.getElementById('settingBusKm');
    if (settingHsrKm) settingHsrKm.value = appState.userSettings.hsrKm;
    if (settingBusKm) settingBusKm.value = appState.userSettings.busKm;
    updateSettingsUI();

    window.userSettings = appState.userSettings;
    initEquipmentUI();
};

export function initSettings(onPublicTransitSettingsChanged) {
    const settingHsrKm = document.getElementById('settingHsrKm');
    const settingBusKm = document.getElementById('settingBusKm');
    const settingDailyAllowance = document.getElementById('settingDailyAllowance');
    const saveRouteSettingsBtn = document.getElementById('saveRouteSettingsBtn');
    const routeSettingsForm = document.getElementById('routeSettingsForm');
    const routeSettingsModalEl = document.getElementById('routeSettingsModal');

    if (settingHsrKm) settingHsrKm.addEventListener('input', updateSettingsUI);
    if (settingBusKm) settingBusKm.addEventListener('input', updateSettingsUI);

    if (routeSettingsModalEl) {
        routeSettingsModalEl.addEventListener('show.bs.modal', () => {
            if (settingHsrKm) settingHsrKm.value = appState.userSettings.hsrKm;
            if (settingBusKm) settingBusKm.value = appState.userSettings.busKm;
            if (settingDailyAllowance) settingDailyAllowance.value = appState.userSettings.defaultDailyAllowance || 400;
            updateSettingsUI();
        });
    }

    if (saveRouteSettingsBtn) {
        saveRouteSettingsBtn.addEventListener('click', async () => {
            if (routeSettingsForm && !routeSettingsForm.checkValidity()) {
                routeSettingsForm.reportValidity();
                return;
            }

            const updatedSettings = {
                ...appState.userSettings,
                hsrKm: parseFloat(settingHsrKm.value) || 0,
                busKm: parseFloat(settingBusKm.value) || 0,
                pricePerKm: 3,
                defaultDailyAllowance: parseFloat(settingDailyAllowance.value) || 400
            };

            appState.userSettings = updatedSettings;
            window.userSettings = appState.userSettings;

            const current = window.firebaseData ? window.firebaseData.currentUser : appState.currentUser;
            const storageKey = (current && current.isGuest)
                ? 'userSettings_guest'
                : (current ? 'userSettings_' + current.uid : 'userSettings');
            localStorage.setItem(storageKey, JSON.stringify(updatedSettings));
            localStorage.setItem('userSettings', JSON.stringify(updatedSettings));

            showToast('設定已更新！', 'success');

            if (window.firebaseData && window.firebaseData.currentUser && !(appState.currentUser && appState.currentUser.isGuest)) {
                try {
                    const { db, doc, setDoc } = window.firebaseData;
                    await setDoc(doc(db, 'userSettings', window.firebaseData.currentUser.uid), updatedSettings, { merge: true });
                } catch (error) {
                    console.error('Error syncing settings to Firestore:', error);
                    showToast(`雲端同步失敗 (${error.code || 'unknown'}): ${error.message || '發生未知錯誤'}，但已儲存在本機`, 'warning');
                }
            }

            const modalEl = document.getElementById('routeSettingsModal');
            if (modalEl) {
                const modal = bootstrap.Modal.getInstance(modalEl);
                if (modal) modal.hide();
            }

            if (typeof onPublicTransitSettingsChanged === 'function') {
                onPublicTransitSettingsChanged();
            }
        });
    }

    const checkAuthAndLoad = () => {
        if ((appState.currentUser && appState.currentUser.isGuest) || (window.firebaseData && window.firebaseData.currentUser)) {
            loadSettings();
        } else {
            setTimeout(checkAuthAndLoad, 500);
        }
    };
    checkAuthAndLoad();
    loadSettings();
}
