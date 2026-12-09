export async function request(path, { method = 'GET', body } = {}) {
  const options = { method };
  if (body instanceof FormData) {
    options.body = body;
  } else if (body !== undefined) {
    options.headers = { 'Content-Type': 'application/json' };
    options.body = JSON.stringify(body);
  }
  return responseData(await fetch('/api' + path, options));
}

export async function importBackup(file) {
  return responseData(await fetch('/api/import', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: file,
  }));
}

export async function exportBackup() {
  await download('/api/export', 'study-desk-backup.json');
}

// Downloads the workspace schedule as an RFC 5545 .ics file (Google / Apple Calendar compatible).
export async function exportCalendar({ subjectId = '', includeTimeBlocks = true } = {}) {
  const query = new URLSearchParams({ includeTimeBlocks: String(includeTimeBlocks) });
  if (subjectId) query.set('subjectId', subjectId);
  await download('/api/export/calendar.ics?' + query, 'workspace-schedule.ics');
}

// Soft-deletes an item. Resolves with the Trash entry ID that "Undo" restores.
export async function softDelete(path) {
  const response = await fetch('/api' + path, { method: 'DELETE' });
  if (!response.ok) await responseData(response);
  return response.headers.get('X-Trash-Id');
}

async function download(url, filename) {
  const response = await fetch(url);
  if (!response.ok) await responseData(response);
  const objectUrl = URL.createObjectURL(await response.blob());
  const link = document.createElement('a');
  link.href = objectUrl;
  link.download = filename;
  link.click();
  setTimeout(() => URL.revokeObjectURL(objectUrl), 1000);
}

async function responseData(response) {
  if (response.status === 204) return undefined;
  const data = await response.json();
  if (!response.ok) {
    const error = new Error(data.error || 'The request could not be completed.');
    if (data.code) error.code = data.code;
    throw error;
  }
  return data;
}
