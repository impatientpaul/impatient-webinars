const esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));

export function googleSettings(session,origin){
 const admin=session.user.role==='admin',ready=session.google?.shared,configured=session.features.googleConnect;
 const callback=origin+'/api/google/callback';
 return `<section class="settings-card" id="team-google"><h2>Google Drive</h2>
 ${ready?`<p class="service-result good"><strong>Connected for the team${session.google.email?' as '+esc(session.google.email):''}.</strong></p><p>Import private documents and save agendas, facilitator’s guides, slides and tracking sheets in the connected account’s folders. You don’t need a separate Google login.</p>`:
 `<p>Connect Google once so everyone can import private documents and save webinar materials in the team’s Drive folders.</p>${!admin?'<p class="help">An administrator needs to finish this setup. You can still paste copy and continue with your webinar.</p>':''}`}
 ${admin?`${configured?`<button type="button" class="cyan" data-action="google-connect">${ready?'Reconnect team Google account':'Connect team Google account'}</button><p class="help">Sign in with the Impatient account that can open the client folders. Its existing access will be used for everyone with a Webinar Studio account.</p>`:''}
 <details class="advanced-settings" ${!configured?'open':''}><summary>${configured?'Google app settings':'One-time Google setup'}</summary>
 <p>This is only needed once, by the person setting up the app.</p>
 <ol class="setup-steps">
 <li><a href="https://console.cloud.google.com/" target="_blank" rel="noopener">Open Google Cloud</a> and create or select a project in the Impatient Health organisation. Call it <strong>Impatient Webinar Studio</strong>.</li>
 <li>Under <strong>APIs &amp; Services → Library</strong>, enable <strong>Google Drive API, Google Docs API, Google Sheets API and Google Slides API</strong>.</li>
 <li>Open <strong>Google Auth Platform</strong>. Use <strong>Impatient Webinar Studio</strong> as the app name and choose <strong>Internal</strong> under Audience. This keeps the connection within Impatient Health. If Internal isn’t available, your Google Workspace administrator needs to put the project in the company organisation.</li>
 <li>Under <strong>Clients</strong>, create a <strong>Web application</strong>. Add the address below as an <strong>Authorised redirect URI</strong>, then download the client’s JSON file. You don’t need to add a JavaScript origin.</li>
 </ol><label class="field">Authorised redirect URI<input id="google-callback" readonly value="${esc(callback)}" onclick="this.select()"></label><button type="button" class="secondary" data-action="copy-google-callback">Copy address</button>
 <form id="google-client-form" class="google-client-form"><label class="field">Google client JSON file<input type="file" name="credentials" accept="application/json,.json" required><span class="help">Use the file downloaded in the previous step. It’s saved securely; don’t post it in Slack or put it in GitHub.</span></label><button type="submit" class="cyan">Save Google setup</button></form>
 <p class="help">Then choose <strong>Connect team Google account</strong> and approve Drive, Docs, Sheets and Slides access. Files stay private under their current sharing settings.</p>
 </details>`:''}</section>`;
}

export function googleImportHelp(session){
 if(session.google?.shared)return '<p class="help">Private documents use the team’s Google connection. Paste a link the connected Impatient account can open.</p>';
 if(session.features.documentImport)return '<p class="help">Private documents use the connected Google account.</p>';
 return '<p class="help">Public Google Docs links work now. Private documents need the team’s Google connection in <a href="#settings">Settings</a>; you can also paste the copy below.</p>';
}
