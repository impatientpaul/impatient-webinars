import {readFile,writeFile,mkdir} from 'node:fs/promises';import {spawnSync} from 'node:child_process';
const config=JSON.parse(await readFile('wrangler.jsonc','utf8'));delete config.containers;delete config.durable_objects;delete config.exports;
config.main='../.local/worker.mjs';config.assets.directory='../dist';config.d1_databases[0].database_id='00000000-0000-0000-0000-000000000000';config.d1_databases[0].migrations_dir='../migrations';
await mkdir('.local',{recursive:true});await writeFile('.local/check.wrangler.json',JSON.stringify(config,null,2));const result=spawnSync('npx',['wrangler','deploy','--dry-run','--config','.local/check.wrangler.json','--outdir','.local/deploy'],{stdio:'inherit',env:{...process.env,WRANGLER_SEND_METRICS:'false'}});process.exit(result.status||0);
