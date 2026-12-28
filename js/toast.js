// Soft bottom floating Toast notification helper (replaces native browser alert())

const ICON_MAP = {
    success: 'bi-check-circle-fill',
    warning: 'bi-exclamation-triangle-fill',
    danger: 'bi-x-circle-fill',
    info: 'bi-info-circle-fill'
};

export function showToast(message, type = 'info', duration = 3200) {
    let container = document.getElementById('appToastContainer');
    if (!container) {
        container = document.createElement('div');
        container.id = 'appToastContainer';
        container.className = 'app-toast-container';
        container.setAttribute('aria-live', 'polite');
        container.setAttribute('aria-atomic', 'true');
        document.body.appendChild(container);
    }

    const toast = document.createElement('div');
    const variant = ICON_MAP[type] ? type : 'info';
    toast.className = `app-toast toast-${variant}`;
    toast.setAttribute('role', variant === 'danger' ? 'alert' : 'status');

    const icon = document.createElement('i');
    icon.className = `bi ${ICON_MAP[variant]} app-toast-icon`;

    const msgSpan = document.createElement('span');
    msgSpan.className = 'app-toast-msg';
    msgSpan.textContent = message == null ? '' : String(message);

    toast.appendChild(icon);
    toast.appendChild(msgSpan);
    container.appendChild(toast);

    // Keep at most 3 stacked toasts
    while (container.children.length > 3) {
        container.removeChild(container.firstElementChild);
    }

    requestAnimationFrame(() => {
        toast.classList.add('show');
    });

    let dismissed = false;
    const dismiss = () => {
        if (dismissed) return;
        dismissed = true;
        toast.classList.remove('show');
        setTimeout(() => toast.remove(), 240);
    };

    toast.addEventListener('click', dismiss);

    const effectiveDuration = variant === 'danger' ? Math.max(duration, 4500) : duration;
    setTimeout(dismiss, effectiveDuration);
}
