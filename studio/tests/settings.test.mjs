import test from 'node:test';
import assert from 'node:assert/strict';
import {database} from './helpers.mjs';
import {settings,setSetting,managedSettings} from '../src/store.mjs';
test('centrally managed connections override saved credentials without exposing their values in status',async()=>{
 const env={DB:database(),SETTINGS_KEY:'synthetic-test-key',ZOOM_ACCOUNT_ID:'synthetic-account',ZOOM_CLIENT_ID:'synthetic-client',ZOOM_CLIENT_SECRET:'synthetic-secret'};
 await setSetting(env,'zoomSecret','older-synthetic-value');
 await setSetting(env,'zoomHub','selected-hub');
 const result=await settings(env);
 assert.equal(result.zoomSecret,'synthetic-secret');
 assert.equal(result.zoomHub,'selected-hub');
 assert.deepEqual(managedSettings(env),['zoomAccount','zoomClient','zoomSecret']);
 assert.ok(!JSON.stringify(managedSettings(env)).includes('synthetic-secret'));
 env.DB.sqlite.close();
});
