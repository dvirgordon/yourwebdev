/**
 * @jest-environment jsdom
 *
 * Unit tests for script.js.
 *
 * script.js captures DOM references in module-level constants at load time, so
 * every test builds the required DOM first and then re-requires the module
 * through loadScript() (jest.isolateModules) to get bindings tied to that DOM.
 */

const HTML = `
  <a class="nav-link" href="index.html" data-page="home"></a>
  <a class="nav-link" href="projects.html" data-page="projects"></a>
  <a class="nav-link" href="about.html" data-page="about"></a>
  <button id="whatsappButton"></button>
  <span id="time"></span>
  <button id="themeToggle"><i class="fas fa-moon"></i></button>
  <div class="window-card"></div>
  <div class="window-card"></div>
  <div id="projects" style="display:none"></div>
  <div id="about" style="display:none"></div>
`;

function loadScript() {
  let mod;
  jest.isolateModules(() => {
    mod = require('../script.js');
  });
  return mod;
}

beforeEach(() => {
  jest.spyOn(console, 'log').mockImplementation(() => {});
  jest.spyOn(console, 'error').mockImplementation(() => {});
  localStorage.clear();
  document.documentElement.removeAttribute('data-theme');
  document.body.innerHTML = HTML;
});

afterEach(() => {
  jest.restoreAllMocks();
  jest.useRealTimers();
});

describe('appState', () => {
  test('defaults to the dark theme when nothing is stored', () => {
    const { appState } = loadScript();
    expect(appState.theme).toBe('dark');
    expect(appState.openWindows).toBeInstanceOf(Set);
    expect(appState.openWindows.size).toBe(0);
  });

  test('reads the persisted theme from localStorage on load', () => {
    localStorage.setItem('theme', 'light');
    const { appState } = loadScript();
    expect(appState.theme).toBe('light');
  });
});

describe('initNavigation', () => {
  test('marks the index link active on the root path', () => {
    const { initNavigation } = loadScript();
    initNavigation();
    const links = document.querySelectorAll('.nav-link');
    expect(links[0].classList.contains('active')).toBe(true);
    expect(links[1].classList.contains('active')).toBe(false);
    expect(links[2].classList.contains('active')).toBe(false);
  });
});

describe('updateClock', () => {
  test('writes the current time as zero-padded 24-hour HH:MM', () => {
    jest.useFakeTimers();
    jest.setSystemTime(new Date('2024-01-01T09:05:00'));
    const { updateClock } = loadScript();

    updateClock();

    expect(document.getElementById('time').textContent).toBe('09:05');
  });
});

describe('updateThemeIcon', () => {
  test('shows a sun icon for the dark theme', () => {
    const { updateThemeIcon } = loadScript();
    updateThemeIcon('dark');
    const icon = document.querySelector('#themeToggle i');
    expect(icon.className).toBe('fas fa-sun');
    expect(icon.style.color).toBe('rgb(255, 215, 0)');
  });

  test('shows a moon icon for the light theme', () => {
    const { updateThemeIcon } = loadScript();
    updateThemeIcon('light');
    const icon = document.querySelector('#themeToggle i');
    expect(icon.className).toBe('fas fa-moon');
    expect(icon.style.color).toBe('rgb(102, 126, 234)');
  });
});

describe('loadThemePreference', () => {
  test('applies the saved theme to the document element', () => {
    localStorage.setItem('theme', 'light');
    const { loadThemePreference, appState } = loadScript();

    loadThemePreference();

    expect(appState.theme).toBe('light');
    expect(document.documentElement.getAttribute('data-theme')).toBe('light');
  });

  test('falls back to dark when no theme is saved', () => {
    const { loadThemePreference, appState } = loadScript();

    loadThemePreference();

    expect(appState.theme).toBe('dark');
    expect(document.documentElement.getAttribute('data-theme')).toBe('dark');
  });
});

describe('modal windows', () => {
  test('showProjectsWindow reveals the projects page and tracks it as open', () => {
    const { showProjectsWindow, appState } = loadScript();

    showProjectsWindow();

    const page = document.getElementById('projects');
    expect(page.style.display).toBe('block');
    expect(appState.openWindows.has('projects')).toBe(true);
  });

  test('showAboutWindow reveals the about page and tracks it as open', () => {
    const { showAboutWindow, appState } = loadScript();

    showAboutWindow();

    const page = document.getElementById('about');
    expect(page.style.display).toBe('block');
    expect(appState.openWindows.has('about')).toBe(true);
  });

  test('hideAllModals hides open modals after the animation delay', () => {
    jest.useFakeTimers();
    const { showProjectsWindow, hideAllModals, appState } = loadScript();

    showProjectsWindow();
    hideAllModals();

    const page = document.getElementById('projects');
    // Still visible until the fade-out timeout elapses.
    expect(page.style.display).toBe('block');

    jest.advanceTimersByTime(300);

    expect(page.style.display).toBe('none');
    expect(appState.openWindows.has('projects')).toBe(false);
  });

  test('hideAllModals is a no-op for modals that are not open', () => {
    jest.useFakeTimers();
    const { hideAllModals } = loadScript();

    hideAllModals();
    jest.advanceTimersByTime(300);

    expect(document.getElementById('about').style.display).toBe('none');
  });
});

describe('testThemeToggle', () => {
  test('toggles data-theme and persists the new value', () => {
    document.documentElement.setAttribute('data-theme', 'dark');
    const { testThemeToggle } = loadScript();

    testThemeToggle();

    expect(document.documentElement.getAttribute('data-theme')).toBe('light');
    expect(localStorage.getItem('theme')).toBe('light');
  });
});
