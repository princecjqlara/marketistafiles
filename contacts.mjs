import { DatabaseSync } from 'node:sqlite'
import { mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

function field(value) {
  const text = String(value)
  // Keep international numbers and formula-like input as text in spreadsheets.
  const prefix = /^[=+@\-]/.test(text) ? "'" : ''
  return '"' + prefix + text.replaceAll('"', '""') + '"'
}

function writeContacts(directory, rows) {
  const lines = rows.map(row => [row.name,row.email,row.phone].map(field).join(','))
  const path = join(directory, 'contacts-' + Date.now() + '.csv')
  mkdirSync(directory, {recursive:true, mode:0o700})
  writeFileSync(path, ['\uFEFFName,Email,Phone', ...lines, ''].join('\r\n'), {mode:0o600, flag:'wx'})
  return path
}

async function cloudContacts(directory) {
  const rows = []
  while (true) {
    const url = new URL('/rest/v1/marketista_users', process.env.SUPABASE_URL)
    url.search = new URLSearchParams({select:'name,email,phone',order:'created_at,id',offset:String(rows.length),limit:'500'}).toString()
    const response = await fetch(url,{headers:{apikey:process.env.SUPABASE_SECRET_KEY},redirect:'error'})
    if (!response.ok) throw Error('Export failed (' + response.status + ')')
    const page = await response.json()
    rows.push(...page)
    if (page.length < 500) break
  }
  return writeContacts(directory,rows)
}

export function exportContacts(directory) {
  const db = new DatabaseSync(join(directory,'classroom.sqlite'), {readOnly:true})
  try {
    const rows = db.prepare('SELECT name, email, phone FROM users ORDER BY id').all()
    return writeContacts(directory,rows)
  } finally {
    db.close()
  }
}

if (import.meta.main) {
  const dir = process.env.DATA_DIR || join(import.meta.dirname,'data')
  console.log(process.argv.includes('--cloud') ? await cloudContacts(dir) : exportContacts(dir))
}
