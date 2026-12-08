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
  const response = await fetch('/api/export');
  if (!response.ok) await responseData(response);
  const url = URL.createObjectURL(await response.blob());
  const download = document.createElement('a');
  download.href = url;
  download.download = 'study-desk-backup.json';
  download.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

async function responseData(response) {
  if (response.status === 204) return undefined;
  const data = await response.json();
  if (!response.ok) throw new Error(data.error || 'The request could not be completed.');
  return data;
}
