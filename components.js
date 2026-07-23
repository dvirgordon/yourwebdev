// Shared configuration and layout components for the DeskDev portfolio.
// These utilities eliminate the navbar, WhatsApp button and service-worker
// markup that was previously duplicated across every HTML page.

const SITE_CONFIG = {
    brand: 'DeskDev',
    whatsappNumber: '972585115974',
    navItems: [
        { href: 'index.html', icon: 'fa-home', label: 'Home' },
        { href: 'projects.html', icon: 'fa-folder', label: 'Projects' },
        { href: 'about.html', icon: 'fa-info-circle', label: 'About' },
        { href: 'pricing.html', icon: 'fa-dollar-sign', label: 'Pricing' }
    ]
};

// Build a wa.me chat URL, optionally pre-filling a message.
function buildWhatsAppUrl(message) {
    const base = `https://wa.me/${SITE_CONFIG.whatsappNumber}`;
    return message ? `${base}?text=${encodeURIComponent(message)}` : base;
}

// Current page file name, defaulting to index.html at the site root.
function getCurrentPage() {
    return window.location.pathname.split('/').pop() || 'index.html';
}

// Render the top navigation bar into #navbar-root, marking the current page.
function renderNavbar() {
    const root = document.getElementById('navbar-root');
    if (!root) return;

    const currentPage = getCurrentPage();
    const links = SITE_CONFIG.navItems.map(item => {
        const isActive = item.href === currentPage;
        return `
                <a href="${item.href}" class="nav-link${isActive ? ' active' : ''}">
                    <i class="fas ${item.icon}"></i>
                    <span>${item.label}</span>
                </a>`;
    }).join('');

    root.innerHTML = `
        <nav class="navbar">
            <div class="nav-brand">
                <i class="fas fa-user-circle"></i>
                <span>${SITE_CONFIG.brand}</span>
            </div>
            <div class="nav-links">${links}
            </div>
            <div class="nav-controls">
                <div class="time" id="time"></div>
                <div class="theme-toggle" id="themeToggle">
                    <i class="fas fa-moon"></i>
                </div>
            </div>
        </nav>`;
}

// Render the floating WhatsApp button into #whatsapp-root.
function renderWhatsAppButton() {
    const root = document.getElementById('whatsapp-root');
    if (!root) return;

    root.innerHTML = `
        <div class="whatsapp-button" id="whatsappButton">
            <i class="fab fa-whatsapp"></i>
        </div>`;
}

// Register the service worker and prompt to update when a new version installs.
function registerServiceWorker() {
    if (!('serviceWorker' in navigator)) return;

    window.addEventListener('load', () => {
        navigator.serviceWorker.register('/sw.js')
            .then((registration) => {
                console.log('Service Worker registered successfully:', registration.scope);

                registration.addEventListener('updatefound', () => {
                    const newWorker = registration.installing;
                    newWorker.addEventListener('statechange', () => {
                        if (newWorker.state === 'installed' && navigator.serviceWorker.controller) {
                            if (confirm(`A new version of ${SITE_CONFIG.brand} is available! Would you like to update?`)) {
                                newWorker.postMessage({ type: 'SKIP_WAITING' });
                                window.location.reload();
                            }
                        }
                    });
                });
            })
            .catch((error) => {
                console.error('Service Worker registration failed:', error);
            });
    });
}

// Offer to install the site as a PWA once the browser reports it is installable.
function initPwaInstallPrompt() {
    let deferredPrompt;

    window.addEventListener('beforeinstallprompt', (e) => {
        e.preventDefault();
        deferredPrompt = e;

        setTimeout(() => {
            if (!deferredPrompt) return;
            if (confirm(`Install ${SITE_CONFIG.brand} as a PWA for a better experience?`)) {
                deferredPrompt.prompt();
                deferredPrompt.userChoice.then((choiceResult) => {
                    console.log(choiceResult.outcome === 'accepted'
                        ? 'User accepted the install prompt'
                        : 'User dismissed the install prompt');
                    deferredPrompt = null;
                });
            }
        }, 3000);
    });

    window.addEventListener('appinstalled', () => {
        console.log(`${SITE_CONFIG.brand} was installed as a PWA`);
    });
}

// Render shared layout synchronously so script.js can query the injected
// elements (nav links, theme toggle, WhatsApp button) when it runs next.
renderNavbar();
renderWhatsAppButton();
registerServiceWorker();
initPwaInstallPrompt();
