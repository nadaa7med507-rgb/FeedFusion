// Prints what is stored in work/following.sqlite3 so you can check the database after a refresh.
// Run:  node --no-warnings check_db.mjs
import { DatabaseSync } from 'node:sqlite'

const db = new DatabaseSync(new URL('../work/following.sqlite3', import.meta.url), { readOnly: true })

console.log('\nPosts stored per platform and account:')
console.table(db.prepare(`
  SELECT username, provider, account, COUNT(*) AS posts, MIN(timestamp) AS oldest, MAX(timestamp) AS newest
  FROM posts GROUP BY username, provider, account`).all().map(row => ({ ...row })))

console.log('Newest 5 posts:')
console.table(db.prepare(`
  SELECT provider, author, substr(content, 1, 40) AS content, timestamp,
         json_array_length(media) AS media_items
  FROM posts ORDER BY timestamp DESC LIMIT 5`).all().map(row => ({ ...row })))

console.log('Total rows:', db.prepare('SELECT COUNT(*) AS n FROM posts').get().n)
