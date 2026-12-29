'use strict';
const {launchBrowser}=require('./launch.cjs');const assert=require('node:assert/strict');
(async()=>{const b=await launchBrowser();try{const p=await b.newPage();await p.goto('data:text/html,<h1>Kern%20browser%20preflight</h1>');assert.equal(await p.locator('h1').textContent(),'Kern browser preflight');console.log('PASS pinned local browser tooling preflight (not app acceptance)')}finally{await b.close()}})().catch(e=>{console.error(e.message);process.exitCode=1});
