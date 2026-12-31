'use strict';
// Load only in the website Node process, after its service environment is set.
// Never mix partial connection profiles or replace an existing configuration.
function configure(env) {
  if (env.BONDI_FLAGS_USE_WEB_DB !== 'on') return 'disabled';
  const fields = ['HOST','PORT','NAME','USER','PASSWORD'];
  if (Object.keys(env).some(k=>k.startsWith('FEATURE_FLAGS_DB_') ||
      ['FEATURE_FLAGS_DATABASE_URL','DATABASE_URL','PGUSER','PGDATABASE','PGHOST','PGPASSWORD','PGPORT',
       'POSTGRES_HOST','POSTGRES_HOSTNAME','POSTGRES_USER','POSTGRES_DB','POSTGRES_PASSWORD','POSTGRES_PORT'].includes(k)))
    return 'preserved';
  const url=env.EARLY_ACCESS_DATABASE_URL;
  if (url) {
    let u;
    try { u=new URL(url); } catch { return 'invalid'; }
    if (!['postgres:','postgresql:'].includes(u.protocol) || u.username!=='bondi_web' ||
        !u.hostname || u.pathname!=='/nakama' || u.hash ||
        [...u.searchParams.keys()].some(k=>!['sslmode','application_name'].includes(k))) return 'invalid';
    env.FEATURE_FLAGS_DATABASE_URL=url;
    return 'url';
  }
  if (env.EARLY_ACCESS_DB_USER!=='bondi_web' || env.EARLY_ACCESS_DB_NAME!=='nakama' ||
      !env.EARLY_ACCESS_DB_HOST || !/^[1-9][0-9]{0,4}$/.test(env.EARLY_ACCESS_DB_PORT||'') ||
      Number(env.EARLY_ACCESS_DB_PORT)>65535) return 'invalid';
  for (const field of fields) {
    const value=env['EARLY_ACCESS_DB_'+field];
    if (value!==undefined) env['FEATURE_FLAGS_DB_'+field]=value;
  }
  return 'fields';
}
module.exports=configure;
if (configure(process.env)==='invalid') console.error('Feature flag connection profile incomplete or unsupported');
