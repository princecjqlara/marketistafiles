import { DatabaseSync } from 'node:sqlite'
import { writeFileSync } from 'node:fs'
import { join } from 'node:path'

function field(value) {
  const text = String(value)
  // Keep international numbers and formula-like input as text in spreadsheets.
  const prefix = /^[=+@\-]/.test(text) ? "'" : ''
  return '"' + prefix + text.replaceAll('"', '""') + '"'
}

export function exportContacts(directory) {
  const db = new DatabaseSync(join(directory,'classroom.sqlite'), {readOnly:true})
  try {
    const rows = db.prepare('SELECT name, email, phone FROM users ORDER BY id').all()
    const lines = rows.map(row => [row.name,row.email,row.phone].map(field).join(','))
    const path = join(directory, 'contacts-' + Date.now() + '.csv')
    writeFileSync(path, ['\uFEFFName,Email,Phone', ...lines, ''].join('\r\n'), {mode:0o600, flag:'wx'})
    return path
  } finally {
    db.close()
  }
}

if (import.meta.main) console.log(exportContacts(process.env.DATA_DIR || join(import.meta.dirname, 'data')))
