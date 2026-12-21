import { check, userProfile } from './auth.mjs'

export function createLocalOperations(db) {
  // Old installations cannot reconstruct signup dates or the time a lesson was finished.
  db.exec('BEGIN IMMEDIATE')
  try {
    const fields = db.prepare('PRAGMA table_info(users)').all().map(row => row.name)
    if (!fields.includes('role')) db.exec("ALTER TABLE users ADD COLUMN role TEXT NOT NULL DEFAULT 'student' CHECK(role IN ('student','admin','subadmin'))")
    if (!fields.includes('createdAt')) db.exec('ALTER TABLE users ADD COLUMN createdAt TEXT')
    if (!fields.includes('lastActiveAt')) db.exec('ALTER TABLE users ADD COLUMN lastActiveAt TEXT')
    if (!db.prepare('PRAGMA table_info(lessons)').all().some(row => row.name === 'completedAt')) {
      db.exec('ALTER TABLE lessons ADD COLUMN completedAt TEXT')
    }
    db.exec(`
      CREATE TABLE IF NOT EXISTS comments (
        id INTEGER PRIMARY KEY, lesson INTEGER NOT NULL, userId INTEGER NOT NULL REFERENCES users ON DELETE CASCADE,
        text TEXT NOT NULL, createdAt TEXT NOT NULL
      );
      CREATE INDEX IF NOT EXISTS comments_by_lesson ON comments(lesson,id);
      CREATE TABLE IF NOT EXISTS reactions (
        lesson INTEGER NOT NULL, userId INTEGER NOT NULL REFERENCES users ON DELETE CASCADE,
        reaction TEXT NOT NULL, PRIMARY KEY(lesson,userId)
      );
      CREATE TABLE IF NOT EXISTS reviews (
        id INTEGER PRIMARY KEY, lesson INTEGER NOT NULL, userId INTEGER NOT NULL REFERENCES users ON DELETE CASCADE,
        stars INTEGER NOT NULL, text TEXT NOT NULL, createdAt TEXT NOT NULL, UNIQUE(lesson,userId)
      );
      CREATE TABLE IF NOT EXISTS tutorial_activity (
        userId INTEGER PRIMARY KEY REFERENCES users ON DELETE CASCADE, chapter INTEGER NOT NULL,
        seconds REAL NOT NULL, updatedAt TEXT NOT NULL, finishedAt TEXT
      );
      CREATE INDEX IF NOT EXISTS comments_by_author ON comments(userId);
      CREATE INDEX IF NOT EXISTS reactions_by_author ON reactions(userId);
      CREATE INDEX IF NOT EXISTS reviews_by_author ON reviews(userId);
    `)
    db.exec('COMMIT')
  } catch (error) {
    db.exec('ROLLBACK')
    throw error
  }

  function directory({ search, offset }, now) {
    const filter = 'WHERE instr(lower(u.email),lower(?)) OR instr(lower(u.name),lower(?))'
    const { total } = db.prepare('SELECT count(*) AS total FROM users u ' + filter).get(search,search)
    const rows = db.prepare(`SELECT u.id,u.name,u.email,u.phone,u.role,u.createdAt,u.lastActiveAt,u.nextChange,p.lessonId AS lastLesson,
      (SELECT count(*) FROM comments WHERE userId=u.id) AS comments,
      (SELECT count(*) FROM reactions WHERE userId=u.id) AS reactions,
      (SELECT count(*) FROM reviews WHERE userId=u.id) AS reviews
      FROM users u LEFT JOIN playback p ON u.id=p.userId ${filter}
      ORDER BY u.createdAt DESC,u.id DESC LIMIT 50 OFFSET ?`).all(search,search,offset)
    const progress = db.prepare('SELECT id,complete,saved,seconds,completedAt FROM lessons WHERE userId=? ORDER BY rowid')
    const users = rows.map(({ id, nextChange, ...user }) => {
      const lessons = {}
      let fallback = null
      for (const row of progress.all(id)) {
        lessons[row.id] = { complete:Boolean(row.complete), saved:Boolean(row.saved), seconds:row.seconds, completedAt:row.completedAt }
        if (!row.complete && row.seconds > 0) fallback = row.id
      }
      const tutorial = db.prepare('SELECT chapter,seconds,updatedAt,finishedAt FROM tutorial_activity WHERE userId=?').get(id) ?? null
      return { ...user, lastLesson:user.lastLesson ?? fallback, needsChange:userProfile({...user,nextChange},now).needsChange, lessons, tutorial }
    })
    return { total, users }
  }

  function feed(lesson,userId) {
    const comments = db.prepare(`SELECT c.id,u.name,c.text,c.createdAt FROM comments c JOIN users u ON u.id=c.userId
      WHERE c.lesson=? ORDER BY c.id DESC LIMIT 50`).all(lesson)
    const reviews = db.prepare(`SELECT r.id,u.name,r.stars,r.text,r.createdAt FROM reviews r JOIN users u ON u.id=r.userId
      WHERE r.lesson=? ORDER BY r.createdAt DESC,r.id DESC LIMIT 50`).all(lesson)
    const reactions = { like:0, love:0, wow:0 }
    for (const row of db.prepare('SELECT reaction,count(*) AS n FROM reactions WHERE lesson=? GROUP BY reaction').all(lesson)) {
      reactions[row.reaction] = row.n
    }
    const myReaction = db.prepare('SELECT reaction FROM reactions WHERE lesson=? AND userId=?').get(lesson,userId)?.reaction ?? null
    const myReview = db.prepare('SELECT stars,text FROM reviews WHERE lesson=? AND userId=?').get(lesson,userId) ?? null
    return { comments,reactions,myReaction,reviews,myReview }
  }

  return function operate(op,args,getActor,now) {
    const readOnly = op === 'users' || op === 'feed'
    db.exec(readOnly ? 'BEGIN' : 'BEGIN IMMEDIATE')
    try {
      const actor = getActor()
      check(actor, 'Sign in to continue.',401)
      check(!userProfile(actor,now).needsChange,'Change your password to continue.',403)
      const admin = actor.role === 'admin'
      const timestamp = now.toISOString()
      let result = {ok:true}
      switch (op) {
        case 'users':
          check(admin,'Administrator access required.',403)
          result = directory(args,now)
          break
        case 'feed':
          result = feed(args.lesson,actor.id)
          break
        case 'activity':
          db.prepare(`INSERT INTO tutorial_activity(userId,chapter,seconds,updatedAt,finishedAt) VALUES(?,?,?,?,?)
            ON CONFLICT(userId) DO UPDATE SET chapter=excluded.chapter, seconds=excluded.seconds,
            updatedAt=excluded.updatedAt, finishedAt=coalesce(tutorial_activity.finishedAt,excluded.finishedAt)`)
            .run(actor.id,args.chapter,args.position,timestamp,args.ended ? timestamp : null)
          break
        case 'create': {
          check((admin && ['student','subadmin'].includes(args.role)) || (actor.role === 'subadmin' && args.role === 'student'),'Account creation permission required.',403)
          const result = db.prepare(`INSERT INTO users(name,email,phone,role,salt,hash,createdAt,nextChange)
            VALUES (?,?,?,?,?,?,?,'1970-01-01') ON CONFLICT(email) DO NOTHING`).run(args.name,args.email,args.phone,args.role,
            Buffer.from(args.salt,'hex'),Buffer.from(args.hash,'hex'),timestamp)
          check(result.changes,'This email is already registered.',409)
          break
        }
        case 'reset': {
          check(admin,'Administrator access required.',403)
          const target = db.prepare('SELECT id,role FROM users WHERE email=?').get(args.email)
          check(target,'Account not found.',404)
          check(target.role !== 'admin','Cannot reset an administrator here.',403)
          db.prepare("UPDATE users SET salt=?,hash=?,nextChange='1970-01-01' WHERE id=?").run(Buffer.from(args.salt,'hex'),Buffer.from(args.hash,'hex'),target.id)
          db.prepare('DELETE FROM sessions WHERE userId=?').run(target.id)
          break
        }
        case 'comment':
          db.prepare('INSERT INTO comments(lesson,userId,text,createdAt) VALUES(?,?,?,?)').run(args.lesson,actor.id,args.text,timestamp)
          break
        case 'react':
          if (args.reaction === null) db.prepare('DELETE FROM reactions WHERE lesson=? AND userId=?').run(args.lesson,actor.id)
          else db.prepare('INSERT INTO reactions VALUES(?,?,?) ON CONFLICT(lesson,userId) DO UPDATE SET reaction=excluded.reaction').run(args.lesson,actor.id,args.reaction)
          break
        case 'review':
          db.prepare(`INSERT INTO reviews(lesson,userId,stars,text,createdAt) VALUES(?,?,?,?,?)
            ON CONFLICT(lesson,userId) DO UPDATE SET stars=excluded.stars,text=excluded.text,createdAt=excluded.createdAt`)
            .run(args.lesson,actor.id,args.stars,args.text,timestamp)
          break
        default: check(false,'Unknown operation.',404)
      }
      if (!readOnly) db.prepare('UPDATE users SET lastActiveAt=? WHERE id=?').run(timestamp,actor.id)
      db.exec('COMMIT')
      return result
    } catch (error) {
      db.exec('ROLLBACK')
      throw error
    }
  }
}
