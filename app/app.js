import { ack, fetchIncidents } from './api.js';

const list = document.querySelector('[data-testid="incident-list"]');
const loader = document.querySelector('[data-testid="loader"]');
const empty = document.querySelector('[data-testid="empty"]');
const error = document.querySelector('[data-testid="error"]');
const confirmDialog = document.querySelector('[data-testid="confirm"]');
const confirmMessage = document.querySelector('[data-testid="confirm-message"]');
const confirmAckButton = document.querySelector('[data-testid="confirm-ack"]');
const confirmCancelButton = document.querySelector('[data-testid="confirm-cancel"]');
const buildSha = document.querySelector('meta[name="build"]').content;
document.querySelector('[data-testid="build-sha"]').textContent = buildSha;

const incidentsById = new Map();
const ackedIds = new Set();
const pendingAcks = new Set();
let loaded = false;
let refreshing = false;
let rendered = false;
let confirmingId = null;

const EU_LOCALES = new Set([
  'AT', 'BE', 'BG', 'CY', 'CZ', 'DE', 'DK', 'EE', 'ES', 'FI', 'FR', 'GR', 'HR', 'HU', 'IE',
  'IT', 'LT', 'LU', 'LV', 'MT', 'NL', 'PL', 'PT', 'RO', 'SE', 'SI', 'SK',
]);

function formatLocalTime(value) {
  const date = new Date(value);
  const locale = navigator.language || 'en';
  const region = new Intl.Locale(locale).maximize().region;
  const parts = new Intl.DateTimeFormat(locale, {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  }).formatToParts(date);
  if (!EU_LOCALES.has(region)) return parts.map((part) => part.value).join('');

  const values = Object.fromEntries(parts.map(({ type, value }) => [type, value]));
  const time = `${values.hour}:${values.minute}${values.dayPeriod ? ` ${values.dayPeriod}` : ''}`;
  return `${values.day}/${values.month}/${values.year} ${time}`;
}

function makeElement(tag, className, text) {
  const element = document.createElement(tag);
  if (className) element.className = className;
  element.textContent = text;
  return element;
}

function render() {
  const incidents = [...incidentsById.values()].sort((a, b) =>
    Date.parse(b.openedAt) - Date.parse(a.openedAt) || String(b.id).localeCompare(String(a.id)),
  );
  const rows = [...list.querySelectorAll('[data-testid="incident-row"]')];

  incidents.forEach((incident, index) => {
    const row = rows[index] || document.createElement('li');
    row.dataset.testid = 'incident-row';
    row.dataset.id = incident.id;
    row.className = `row ${incident.severity}`;

    const content = document.createDocumentFragment();
    content.append(
      makeElement('span', 'id', incident.id),
      makeElement('span', 'sev', incident.severity),
      makeElement('span', 'what', `${incident.service} · ${incident.region} · ${incident.summary}`),
    );

    const time = makeElement('time', '', formatLocalTime(incident.openedAt));
    time.dateTime = incident.openedAt;
    content.append(time);

    if (ackedIds.has(incident.id)) {
      const mark = makeElement('span', 'acked', 'Acked');
      mark.dataset.testid = 'acked';
      content.append(mark);
    } else {
      const button = makeElement('button', 'ack', pendingAcks.has(incident.id) ? 'Saving…' : 'Ack');
      button.type = 'button';
      button.dataset.testid = 'ack';
      button.dataset.id = incident.id;
      button.disabled = pendingAcks.has(incident.id);
      content.append(button);
    }

    row.replaceChildren(content);
    if (!row.isConnected) list.append(row);
  });

  for (const row of rows.slice(incidents.length)) row.remove();
  empty.hidden = !loaded || incidents.length > 0;
}

async function refresh() {
  if (refreshing) return;
  refreshing = true;
  error.hidden = true;

  try {
    const page = await fetchIncidents();
    let changed = false;
    for (const incident of page.incidents) {
      const previous = incidentsById.get(incident.id);
      if (!previous || JSON.stringify(previous) !== JSON.stringify(incident)) changed = true;
      incidentsById.set(incident.id, incident);
    }
    loaded = true;
    if (!rendered || changed) {
      render();
      rendered = true;
    }
  } catch (cause) {
    error.textContent = `Could not load incidents: ${cause.message}`;
    error.hidden = false;
  } finally {
    refreshing = false;
    if (loaded) loader.hidden = true;
  }
}

list.addEventListener('click', (event) => {
  const button = event.target.closest('[data-testid="ack"]');
  if (!button || !list.contains(button)) return;
  const id = button.dataset.id;
  if (confirmDialog.open || pendingAcks.has(id) || ackedIds.has(id)) return;

  confirmingId = id;
  confirmMessage.textContent = `Confirm acknowledgement for incident ${id}?`;
  confirmDialog.showModal();
});

confirmCancelButton.addEventListener('click', () => {
  confirmingId = null;
  confirmDialog.close();
});

confirmDialog.addEventListener('cancel', (event) => {
  event.preventDefault();
  confirmingId = null;
  confirmDialog.close();
});

confirmAckButton.addEventListener('click', async () => {
  const id = confirmingId;
  confirmingId = null;
  confirmDialog.close();
  if (!id || pendingAcks.has(id) || ackedIds.has(id)) return;

  pendingAcks.add(id);
  render();
  try {
    await ack(id);
    ackedIds.add(id);
  } catch (cause) {
    error.textContent = `Could not acknowledge ${id}: ${cause.message}`;
    error.hidden = false;
  } finally {
    pendingAcks.delete(id);
    render();
  }
});

await refresh();
window.setInterval(refresh, 2_000);
