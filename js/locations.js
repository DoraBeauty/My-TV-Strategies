import {
    collection, addDoc, query, onSnapshot, doc, updateDoc, deleteDoc, serverTimestamp
} from "https://www.gstatic.com/firebasejs/10.8.1/firebase-firestore.js";
import { appState, db } from './state.js';
import { escapeHtml, withTimeout } from './utils.js';
import { showToast } from './toast.js';
import { updateFormSuggestions } from './suggestions.js';

let unsubscribeLocations = null;
let locationToDeleteId = null;
let locationModal = null;
let deleteLocationConfirmModal = null;
let onLocationsUpdatedCb = null;

function notifyLocationsUpdated() {
    updateFormSuggestions();
    if (typeof onLocationsUpdatedCb === 'function') {
        onLocationsUpdatedCb();
    }
}

export function loadLocations() {
    if (unsubscribeLocations) {
        unsubscribeLocations();
        unsubscribeLocations = null;
    }

    const currentUser = appState.currentUser;
    if (currentUser && currentUser.isGuest) {
        appState.currentLocations = JSON.parse(localStorage.getItem('guest_locations') || '[]');
        renderLocations();
        notifyLocationsUpdated();
        return;
    }

    if (!currentUser) return;

    const locationsContainer = document.getElementById('locationsContainer');
    try {
        const q = query(collection(db, 'locations'));

        unsubscribeLocations = onSnapshot(q, (snapshot) => {
            appState.currentLocations = [];
            snapshot.forEach((docSnap) => {
                appState.currentLocations.push({ id: docSnap.id, ...docSnap.data() });
            });

            appState.currentLocations.sort((a, b) => {
                const timeA = a.createdAt && a.createdAt.toDate ? a.createdAt.toDate().getTime() : 0;
                const timeB = b.createdAt && b.createdAt.toDate ? b.createdAt.toDate().getTime() : 0;
                return timeB - timeA;
            });

            renderLocations();
            notifyLocationsUpdated();
        }, (error) => {
            console.error('Error loading locations:', error);
            if (locationsContainer) {
                locationsContainer.innerHTML = `<div class="text-danger text-center">載入陣地資料失敗: ${escapeHtml(error.message)}</div>`;
            }
        });
    } catch (e) {
        console.error('Setup locations listener failed', e);
    }
}

export function renderLocations() {
    const locationsContainer = document.getElementById('locationsContainer');
    const locationSearchInput = document.getElementById('locationSearchInput');
    if (!locationsContainer) return;

    const currentUser = appState.currentUser;
    let locations = appState.currentLocations || [];
    const keyword = locationSearchInput ? locationSearchInput.value.trim().toLowerCase() : '';

    if (keyword) {
        locations = locations.filter(loc => loc.name && loc.name.toLowerCase().includes(keyword));
    }

    const ADMIN_EMAIL = 'hephaestus161@gmail.com';
    const isUserAdmin = currentUser && currentUser.email === ADMIN_EMAIL;

    const addLocationBtn = document.getElementById('addLocationBtn');
    if (addLocationBtn) {
        addLocationBtn.style.display = (isUserAdmin || (currentUser && currentUser.isGuest))
            ? 'inline-block'
            : 'none';
    }

    if (!locations || locations.length === 0) {
        locationsContainer.innerHTML = `
            <div class="text-center text-muted py-5">
                <i class="bi bi-geo-alt opacity-50 mb-3 d-block" style="font-size: 3rem;"></i>
                <p>目前還沒有任何陣地圖資，點擊右上角新增吧！</p>
            </div>
        `;
        return;
    }

    const grouped = {
        '北部': [],
        '中部': [],
        '南部': [],
        '東部': [],
        '外島': []
    };
    const others = [];

    locations.forEach(loc => {
        if (grouped[loc.region]) {
            grouped[loc.region].push(loc);
        } else {
            others.push(loc);
        }
    });

    const currentUserId = currentUser ? currentUser.uid : null;
    let regionIndex = 0;

    const renderGroup = (regionName, locs) => {
        if (locs.length === 0) return '';

        const regionIdSafe = `collapseRegion_${regionIndex++}`;
        const isExpanded = keyword !== '' ? 'true' : 'false';
        const collapseClass = keyword !== '' ? 'collapse show' : 'collapse';
        const buttonClass = keyword !== ''
            ? 'accordion-button bg-custom-light text-main-custom fw-bold rounded-4 shadow-sm'
            : 'accordion-button collapsed bg-custom-light text-main-custom fw-bold rounded-4 shadow-sm';

        let groupHtml = `
            <div class="accordion-item bg-transparent border-0 mb-3">
                <h2 class="accordion-header" id="heading_${regionIdSafe}">
                    <button class="${buttonClass}" type="button" data-bs-toggle="collapse" data-bs-target="#${regionIdSafe}" aria-expanded="${isExpanded}" aria-controls="${regionIdSafe}" style="border: none;">
                        <i class="bi bi-geo-alt text-primary me-2"></i>
                        <span class="fw-bold text-main-custom me-2">${escapeHtml(regionName)}</span>
                        <span class="badge bg-secondary rounded-pill">${locs.length}</span>
                    </button>
                </h2>
                <div id="${regionIdSafe}" class="accordion-collapse ${collapseClass}" aria-labelledby="heading_${regionIdSafe}">
                    <div class="accordion-body p-0 mt-2 rounded-4 shadow-sm bg-custom-card">
                        <div class="list-group list-group-flush rounded-4">
        `;

        locs.forEach(loc => {
            const canEditOrDelete = isUserAdmin || (currentUser && currentUser.isGuest);
            const isOwner = currentUserId ? loc.userId === currentUserId : false;

            groupHtml += `
                <div class="list-group-item bg-transparent border-color d-flex justify-content-between align-items-center py-3">
                    <div class="d-flex flex-column gap-1">
                        <span class="fw-bold text-main-custom">${escapeHtml(loc.name)}</span>
                        ${isUserAdmin && !isOwner ? `<small class="text-muted"><i class="bi bi-person me-1"></i>建立者: ${escapeHtml(loc.userId)}</small>` : ''}
                    </div>
                    <div class="d-flex gap-2">
                        <a href="${escapeHtml(loc.mapUrl)}" target="_blank" rel="noopener noreferrer" class="btn btn-sm btn-outline-primary rounded-pill d-flex align-items-center">
                            <i class="bi bi-cursor-fill me-1"></i> 導航
                        </a>
                        ${canEditOrDelete ? `
                            <div class="dropdown">
                                <button class="btn btn-sm btn-custom-light text-main-custom rounded-circle" type="button" data-bs-toggle="dropdown" aria-expanded="false" style="width: 30px; height: 30px; padding: 0;">
                                    <i class="bi bi-three-dots-vertical"></i>
                                </button>
                                <ul class="dropdown-menu dropdown-menu-end shadow-sm border-0" style="border-radius: 12px;">
                                    <li><button class="dropdown-item edit-location-btn" data-id="${escapeHtml(loc.id)}"><i class="bi bi-pencil me-2 text-muted"></i>編輯</button></li>
                                    <li><button class="dropdown-item text-danger delete-location-btn" data-id="${escapeHtml(loc.id)}"><i class="bi bi-trash me-2"></i>刪除</button></li>
                                </ul>
                            </div>
                        ` : ''}
                    </div>
                </div>
            `;
        });

        groupHtml += `
                        </div>
                    </div>
                </div>
            </div>
        `;
        return groupHtml;
    };

    let html = `<div class="accordion" id="locationsAccordion">${renderGroup('北部', grouped['北部'])}`;
    html += renderGroup('中部', grouped['中部']);
    html += renderGroup('南部', grouped['南部']);
    html += renderGroup('東部', grouped['東部']);
    html += renderGroup('外島', grouped['外島']);

    if (others.length > 0) {
        html += renderGroup('其他', others);
    }
    html += `</div>`;

    locationsContainer.innerHTML = html;

    const locIdInput = document.getElementById('locId');
    const locRegionInput = document.getElementById('locRegion');
    const locNameInput = document.getElementById('locName');
    const locUrlInput = document.getElementById('locUrl');

    document.querySelectorAll('.edit-location-btn').forEach(btn => {
        btn.addEventListener('click', (e) => {
            const id = e.currentTarget.getAttribute('data-id');
            const loc = locations.find(l => l.id === id);
            if (loc) {
                document.getElementById('locationModalTitle').textContent = '編輯陣地';
                locIdInput.value = loc.id;
                locRegionInput.value = loc.region;
                locNameInput.value = loc.name;
                locUrlInput.value = loc.mapUrl;
                locationModal.show();
            }
        });
    });

    document.querySelectorAll('.delete-location-btn').forEach(btn => {
        btn.addEventListener('click', (e) => {
            locationToDeleteId = e.currentTarget.getAttribute('data-id');
            deleteLocationConfirmModal.show();
        });
    });
}

export function initLocations(onLocationsUpdated = null) {
    onLocationsUpdatedCb = onLocationsUpdated;
    const locationModalEl = document.getElementById('locationModal');
    const deleteLocationModalEl = document.getElementById('deleteLocationConfirmModal');
    if (locationModalEl) locationModal = new bootstrap.Modal(locationModalEl);
    if (deleteLocationModalEl) deleteLocationConfirmModal = new bootstrap.Modal(deleteLocationModalEl);

    const locationForm = document.getElementById('locationForm');
    const locIdInput = document.getElementById('locId');
    const locRegionInput = document.getElementById('locRegion');
    const locNameInput = document.getElementById('locName');
    const locUrlInput = document.getElementById('locUrl');
    const saveLocationBtn = document.getElementById('saveLocationBtn');
    const saveLocationSpinner = document.getElementById('saveLocationSpinner');
    const confirmDeleteLocationBtn = document.getElementById('confirmDeleteLocationBtn');
    const deleteLocationSpinner = document.getElementById('deleteLocationSpinner');
    const locationSearchInput = document.getElementById('locationSearchInput');
    const addLocationBtn = document.getElementById('addLocationBtn');

    if (locationSearchInput) {
        locationSearchInput.addEventListener('input', renderLocations);
    }

    if (addLocationBtn) {
        addLocationBtn.addEventListener('click', () => {
            document.getElementById('locationModalTitle').textContent = '新增陣地';
            locationForm.reset();
            locIdInput.value = '';
        });
    }

    if (saveLocationBtn) {
        saveLocationBtn.addEventListener('click', async () => {
            if (!locationForm.checkValidity()) {
                locationForm.reportValidity();
                return;
            }

            const locId = locIdInput.value;
            const region = locRegionInput.value;
            const name = locNameInput.value.trim();
            const mapUrl = locUrlInput.value.trim();

            if (!appState.currentUser) {
                showToast('請先登入', 'warning');
                return;
            }

            saveLocationBtn.disabled = true;
            saveLocationSpinner.classList.remove('d-none');

            try {
                const isGuest = appState.currentUser.isGuest;
                const locationData = {
                    region,
                    name,
                    mapUrl,
                    updatedAt: isGuest ? new Date().toISOString() : serverTimestamp()
                };

                if (isGuest) {
                    const localData = JSON.parse(localStorage.getItem('guest_locations') || '[]');
                    if (locId) {
                        const index = localData.findIndex(l => l.id === locId);
                        if (index !== -1) {
                            localData[index] = { ...localData[index], ...locationData };
                        }
                    } else {
                        locationData.id = Date.now().toString();
                        locationData.userId = 'guest_user';
                        locationData.createdAt = new Date().toISOString();
                        localData.unshift(locationData);
                    }
                    localStorage.setItem('guest_locations', JSON.stringify(localData));
                    loadLocations();
                } else {
                    if (locId) {
                        const locRef = doc(db, 'locations', locId);
                        await withTimeout(updateDoc(locRef, locationData), 15000, '更新陣地逾時');
                    } else {
                        locationData.userId = appState.currentUser.uid;
                        locationData.createdAt = serverTimestamp();
                        await withTimeout(addDoc(collection(db, 'locations'), locationData), 15000, '新增陣地逾時');
                    }
                }
                locationModal.hide();
                showToast(locId ? '已更新陣地資訊' : '已新增陣地', 'success');
            } catch (error) {
                console.error('Error saving location:', error);
                showToast('儲存陣地失敗: ' + error.message, 'danger');
            } finally {
                saveLocationBtn.disabled = false;
                saveLocationSpinner.classList.add('d-none');
            }
        });
    }

    if (confirmDeleteLocationBtn) {
        confirmDeleteLocationBtn.addEventListener('click', async () => {
            if (!locationToDeleteId) return;

            confirmDeleteLocationBtn.disabled = true;
            deleteLocationSpinner.classList.remove('d-none');

            try {
                if (appState.currentUser && appState.currentUser.isGuest) {
                    let localData = JSON.parse(localStorage.getItem('guest_locations') || '[]');
                    localData = localData.filter(l => l.id !== locationToDeleteId);
                    localStorage.setItem('guest_locations', JSON.stringify(localData));
                    loadLocations();
                } else {
                    await withTimeout(deleteDoc(doc(db, 'locations', locationToDeleteId)), 15000, '刪除陣地逾時');
                }
                deleteLocationConfirmModal.hide();
                locationToDeleteId = null;
                showToast('已刪除陣地', 'success');
            } catch (error) {
                console.error('Error deleting location:', error);
                showToast('刪除失敗: ' + error.message, 'danger');
            } finally {
                confirmDeleteLocationBtn.disabled = false;
                deleteLocationSpinner.classList.add('d-none');
            }
        });
    }
}
