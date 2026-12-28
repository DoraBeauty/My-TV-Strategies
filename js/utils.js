// Shared pure utility and calculation helpers

export const escapeHtml = (unsafe) =>
    (unsafe || '').toString().replace(/[&<"'>]/g, c => ({
        '&': '&amp;',
        '<': '&lt;',
        '>': '&gt;',
        '"': '&quot;',
        "'": '&#39;'
    }[c]));

// Timeout wrapper for Firestore/Storage promises
export const withTimeout = (promise, ms, errorMessage = '操作逾時，請檢查網路狀態') => {
    let timer;
    const timeoutPromise = new Promise((_, reject) => {
        timer = setTimeout(() => reject(new Error(errorMessage)), ms);
    });
    return Promise.race([promise, timeoutPromise]).finally(() => clearTimeout(timer));
};

// Helper to get complete transport cost for display/stats
export function getCompleteTransportCost(record) {
    let cost = parseFloat(record.transportCost) || 0;
    if (record.transportCostIncludesTickets) {
        return cost;
    }
    // Backward compatibility for old records
    if (record.tickets) {
        if (record.tickets.hsr) {
            cost += parseFloat(record.tickets.hsr.go?.amount) || 0;
            cost += parseFloat(record.tickets.hsr.return?.amount) || 0;
        }
        if (record.tickets.bus) {
            cost += parseFloat(record.tickets.bus.go?.amount) || 0;
            cost += parseFloat(record.tickets.bus.return?.amount) || 0;
        }
    }
    return cost;
}

// Helpers for settlement reconciliation (expected vs actual deposited amount)
export function getExpectedAmount(record) {
    if (typeof record.totalAmount === 'number' && !isNaN(record.totalAmount)) {
        return record.totalAmount;
    }
    let receiptSum = 0;
    if (record.receipts) {
        record.receipts.forEach(x => { receiptSum += parseFloat(x.price) || 0; });
    }
    return (parseFloat(record.allowance) || 0) + getCompleteTransportCost(record) + receiptSum;
}

export function getActualSettledAmount(record) {
    if (!record.isSettled) return null;
    if (typeof record.settledAmount === 'number' && !isNaN(record.settledAmount)) {
        return record.settledAmount;
    }
    // Backward compatibility: older settled records without settledAmount are treated as matching expected
    return getExpectedAmount(record);
}

export function getSettlementDiff(record) {
    if (!record.isSettled) return null;
    return getActualSettledAmount(record) - getExpectedAmount(record);
}

export function formatSignedCurrency(amount) {
    const absFormatted = Math.abs(amount).toLocaleString();
    if (amount > 0) return `+$${absFormatted}`;
    if (amount < 0) return `-$${absFormatted}`;
    return '$0';
}

export function getDiffColorClass(diff) {
    if (diff < 0) return 'diff-negative';
    if (diff > 0) return 'diff-positive';
    return 'diff-zero';
}

export function formatDateInputLocal(dateVal) {
    const d = dateVal ? new Date(dateVal) : new Date();
    const target = isNaN(d.getTime()) ? new Date() : d;
    const yyyy = target.getFullYear();
    const mm = String(target.getMonth() + 1).padStart(2, '0');
    const dd = String(target.getDate()).padStart(2, '0');
    return `${yyyy}-${mm}-${dd}`;
}
