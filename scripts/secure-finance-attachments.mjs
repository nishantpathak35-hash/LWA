import { createClient } from '@libsql/client';
import { v2 as cloudinary } from 'cloudinary';
import { pathToFileURL } from 'node:url';

const scope = "entity_type IN ('invoice','po','purchase_order')";
const legacy = "file_data LIKE 'https://res.cloudinary.com/%/upload/%'";

export async function secureFinanceAttachments(db, cloud, cloudName, apply = false) {
  const { rows: [inventory] } = await db.execute(
    `SELECT COUNT(*) AS total, COUNT(CASE WHEN ${legacy} THEN 1 END) AS legacy,
     COUNT(CASE WHEN file_data LIKE 'https://res.cloudinary.com/%/authenticated/%' THEN 1 END) AS authenticated,
     COUNT(CASE WHEN file_data LIKE 'http%' AND NOT (${legacy}) AND file_data NOT LIKE 'https://res.cloudinary.com/%/authenticated/%' THEN 1 END) AS other_remote
     FROM attachments WHERE ${scope}`);
  const result = { ...inventory, migrated: 0, manual_review: 0 };
  if (!apply || !inventory.legacy) return result;
  await db.execute('CREATE TABLE IF NOT EXISTS attachment_privacy_migrations (source_url TEXT PRIMARY KEY, asset_id TEXT NOT NULL)');
  let cursor = 0;
  while (true) {
    const { rows } = await db.execute({ sql: `SELECT id, file_data FROM attachments WHERE ${scope} AND ${legacy} AND id > ? ORDER BY id LIMIT 25`, args: [cursor] });
    if (!rows.length) return result;
    for (const { id, file_data: source } of rows) {
      cursor = id;
      const { pathname } = new URL(source);
      const match = pathname.match(/^\/([^/]+)\/(image|video|raw)\/upload\/v\d+\/(erp_attachments\/(?:invoice|po|purchase_order)\/.+)$/);
      if (!match || match[1] !== cloudName) { result.manual_review++; continue; }
      const refs = await db.execute({ sql: `SELECT 1 FROM attachments WHERE file_data = ? AND NOT (${scope}) LIMIT 1`, args: [source] });
      if (refs.rows.length) { result.manual_review++; continue; }
      const resource_type = match[2];
      const name = decodeURIComponent(match[3]);
      const publicId = resource_type === 'raw' ? name : name.replace(/\.[^./]+$/, '');
      const readJournal = () => db.execute({ sql: 'SELECT asset_id FROM attachment_privacy_migrations WHERE source_url = ?', args: [source] });
      let journal = (await readJournal()).rows[0];
      if (!journal) {
        const original = await cloud.api.resource(publicId, { resource_type, type: 'upload' });
        await db.execute({ sql: 'INSERT OR IGNORE INTO attachment_privacy_migrations VALUES (?,?)', args: [source, original.asset_id] });
        journal = (await readJournal()).rows[0];
      }
      let target;
      try { target = await cloud.api.resource(publicId, { resource_type, type: 'authenticated' }); }
      catch (error) {
        if (error.http_code !== 404 && error.error?.http_code !== 404) throw error;
        const original = await cloud.api.resource(publicId, { resource_type, type: 'upload' });
        if (original.asset_id !== journal.asset_id) throw new Error('Source asset identity changed');
        target = await cloud.uploader.rename(publicId, publicId, { resource_type, type: 'upload', to_type: 'authenticated', overwrite: false, invalidate: true });
      }
      if (target.asset_id !== journal.asset_id || target.type !== 'authenticated' || !target.secure_url?.startsWith(`https://res.cloudinary.com/${cloudName}/${resource_type}/authenticated/`)) {
        throw new Error('Private asset identity could not be verified');
      }
      const written = await db.execute({ sql: `UPDATE attachments SET file_data = ? WHERE ${scope} AND id = ? AND file_data = ?`, args: [target.secure_url, id, source] });
      result.migrated += written.rowsAffected;
    }
  }
}

if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) {
  const apply = process.argv.includes('--apply');
  const env = process.env;
  if (!env.TURSO_DATABASE_URL || (apply && (!env.CLOUDINARY_CLOUD_NAME || !env.CLOUDINARY_API_KEY || !env.CLOUDINARY_API_SECRET))) {
    throw new Error('Missing database or migration credentials');
  }
  const db = createClient({ url: env.TURSO_DATABASE_URL, authToken: env.TURSO_AUTH_TOKEN });
  cloudinary.config({ cloud_name: env.CLOUDINARY_CLOUD_NAME, api_key: env.CLOUDINARY_API_KEY, api_secret: env.CLOUDINARY_API_SECRET });
  try {
    const counts = await secureFinanceAttachments(db, cloudinary, env.CLOUDINARY_CLOUD_NAME, apply);
    console.log(JSON.stringify(counts));
    if (counts.manual_review || counts.other_remote) process.exitCode = 2;
  } catch (error) {
    console.error('Attachment privacy check incomplete.', error.code || error.cause?.code || error.name || 'Provider error');
    process.exitCode = 1;
  } finally { db.close(); }
}
