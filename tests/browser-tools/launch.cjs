'use strict';
/** Isolated test-only browser provisioning. No app/runtime dependency and no
 * browser binaries tracked. Use explicit externally installed local executable
 * if supplied, otherwise the pinned test package extracts its own Chromium.
 */
async function launchBrowser(){
  let engine, engineVersion, args=[];
  let executablePath=process.env.GUARD_CHROMIUM_PATH;
  try{
    engine=require('playwright-core').chromium;
    engineVersion=require('playwright-core/package.json').version;
  }catch(error){
    if(process.env.GUARD_ALLOW_LEGACY_BROWSER!=='1')throw new Error('Install pinned local test tools: npm ci --prefix tests/browser-tools --ignore-scripts --no-audit --no-fund');
    engine=require('playwright').chromium;
    engineVersion=require('playwright/package.json').version;
    console.warn('Using explicit legacy external Playwright '+engineVersion+'; pinned toolchain reproduction not demonstrated.');
  }
  if(!executablePath){
    const pack=(await import('@sparticuz/chromium')).default;
    executablePath=await pack.executablePath();args=pack.args.filter(arg=>arg!=='--single-process');
  }
  const browser=await engine.launch({headless:true,executablePath,args});
  console.log('Guard browser test-only toolchain: Playwright '+engineVersion+', Chromium '+browser.version());
  return browser;
}
module.exports={launchBrowser};
