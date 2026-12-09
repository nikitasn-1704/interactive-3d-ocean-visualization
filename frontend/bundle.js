const fs = require('fs');
const path = require('path');

const baseDir = __dirname;
const css = fs.readFileSync(path.join(baseDir, 'assets', 'css', 'styles.css'), 'utf8');
const dataJs = fs.readFileSync(path.join(baseDir, 'assets', 'js', 'ocean-data.js'), 'utf8');
const sceneJs = fs.readFileSync(path.join(baseDir, 'assets', 'js', 'ocean-scene.js'), 'utf8');
const compJs = fs.readFileSync(path.join(baseDir, 'assets', 'js', 'comparison-charts.js'), 'utf8');
const appJs = fs.readFileSync(path.join(baseDir, 'assets', 'js', 'app.js'), 'utf8');

let html = fs.readFileSync(path.join(baseDir, 'index.html'), 'utf8');

// Inline CSS
html = html.replace('<link rel="stylesheet" href="assets/css/styles.css">', `<style>\n${css}\n</style>`);

// Inline JavaScript modules
const bundleScripts = `
<script>
${dataJs}
</script>
<script>
${sceneJs}
</script>
<script>
${compJs}
</script>
<script>
${appJs}
</script>
`;

html = html.replace(/<script src="assets\/js\/ocean-data\.js"><\/script>[\s\S]*?<script src="assets\/js\/app\.js"><\/script>/, bundleScripts.trim());

fs.writeFileSync(path.join(baseDir, 'the-brine.html'), html, 'utf8');
console.log('the-brine.html successfully generated! Size:', fs.statSync(path.join(baseDir, 'the-brine.html')).size, 'bytes');
