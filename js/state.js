import { initializeApp } from "https://www.gstatic.com/firebasejs/10.8.1/firebase-app.js";
import { getAuth } from "https://www.gstatic.com/firebasejs/10.8.1/firebase-auth.js";
import { getFirestore } from "https://www.gstatic.com/firebasejs/10.8.1/firebase-firestore.js";
import { getStorage } from "https://www.gstatic.com/firebasejs/10.8.1/firebase-storage.js";

const firebaseConfig = {
    apiKey: "AIzaSyB-H_WrTxjXkb1eVTDK-Xa9Bo-JXYl6KSc",
    authDomain: "business-trip-f7328.firebaseapp.com",
    projectId: "business-trip-f7328",
    storageBucket: "business-trip-f7328.firebasestorage.app",
    messagingSenderId: "898958315644",
    appId: "1:898958315644:web:f3b2f8a01661458029b9f9"
};

export const firebaseApp = initializeApp(firebaseConfig);
export const auth = getAuth(firebaseApp);
export const db = getFirestore(firebaseApp);
export const storage = getStorage(firebaseApp);

export function createDefaultSettings() {
    return {
        hsrKm: 20,
        busKm: 10,
        pricePerKm: 3,
        equipmentCatalog: [],
        defaultDailyAllowance: 400
    };
}

// Shared mutable application state accessed across ES modules
export const appState = {
    currentUser: null,
    currentRecords: [],
    currentAuditLogs: [],
    currentLocations: [],
    userSettings: createDefaultSettings(),
    currentEquipmentList: [],
    currentEquipmentTotalQty: 0,
    currentEquipmentNote: '',
    currentDailyRate: 400
};
