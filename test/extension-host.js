const {runTests}=require('@vscode/test-electron');
const path=require('node:path');
// A parent Electron-based terminal may export this; GUI tests require normal Electron.
delete process.env.ELECTRON_RUN_AS_NODE;
runTests({vscodeExecutablePath:process.env.VSCODE_EXECUTABLE_PATH,extensionDevelopmentPath:path.resolve(__dirname,'..'),extensionTestsPath:path.resolve(__dirname,'host-suite.js'),launchArgs:['--disable-extensions','--skip-welcome','--skip-release-notes','--disable-workspace-trust',
  '--user-data-dir='+path.resolve(__dirname,'../.vscode-test/compare-user-data'),
  '--extensions-dir='+path.resolve(__dirname,'../.vscode-test/compare-extensions')
],extensionTestsEnv:{ELECTRON_ENABLE_LOGGING:'0'}}).catch(error=>{console.error(error);process.exitCode=1;});
