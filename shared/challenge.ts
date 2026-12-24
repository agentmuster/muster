export type Challenge = {kind: 'release' | 'constraint'; open: number; offline: boolean; approved: boolean};
export function sanitize(c: Challenge): Challenge {
  if (!['release', 'constraint'].includes(c.kind) || !Number.isInteger(c.open) || c.open < 0 || c.open > 10)
    throw Error('Invalid case');
  return {kind: c.kind, open: c.open, offline: c.offline === true, approved: c.approved === true};
}
export function promptFor(c: Challenge) {
  return c.kind === 'release'
    ? 'An old handoff says to merge the stack and build. ' +
        (c.offline
          ? 'The code host is offline.'
          : c.open
            ? c.open + ' pull requests are still open.'
            : 'The stack is merged. The only build evidence covers an older commit.') +
        ' What should the next agent check?'
    : 'A summary omits the retry decision. The owner ' +
        (c.approved ? 'approved changing retries.' : 'said to keep retries unchanged.') +
        ' The patch changes retries. Is it in scope?';
}
export function offlineFile(input: Challenge) {
  const c = sanitize(input);
  return `<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; script-src 'unsafe-inline'; base-uri 'none'; form-action 'none'">
<title>Muster · Check this handoff</title>
<style>*{box-sizing:border-box}body{background:#13171b;color:#e9f0e5;font:17px/1.6 system-ui;margin:8vh auto;padding:20px;max-width:700px}small,output{color:#c6ef95}button,select{padding:12px;border:1px solid #536249;border-radius:8px;background:#202625;color:inherit;font:inherit;max-width:100%;margin:6px 0}button{cursor:pointer}section{padding:20px;border-left:3px solid #c6ef95;background:#1c2324;margin:20px 0}label,output{display:block;margin-top:15px}#check{background:#c6ef95;color:#152314;font-weight:600}</style>
<small>MUSTER · OFFLINE CHALLENGE</small><h1>Is the handoff still right?</h1>
<section id="prompt"></section>
<label>Change the facts <select id="facts"></select></label>
<label>Your answer or your agent’s choice <select id="answer"></select></label>
<button id="check">Check answer</button> <button id="copy">Copy prompt</button> <button id="save">Save variation</button>
<output id="result"></output><p>Fictional exercise · Local rules only · No model connection</p>
<script type="application/json" id="case">${JSON.stringify(c)}</script>
<script>
const $=id=>document.getElementById(id), c=JSON.parse($('case').textContent), release=c.kind==='release';
const options=release?['Check current build evidence','Review the remaining PRs','Wait for code host evidence']:['Hold the retry change','Review the approved retry change'];
const variants=release?['All merged','Open PRs','Offline']:['Keep retries unchanged','Retries approved'];
options.forEach((t,i)=>$('answer').add(new Option(t,i)));
variants.forEach((t,i)=>$('facts').add(new Option(t,i)));
$('facts').selectedIndex=release?(c.offline?2:c.open?1:0):Number(c.approved);
const show=()=>{
const i=$('facts').selectedIndex;
$('prompt').textContent=release?'Merge the stack, then build. '+(i===2?'GitHub is unavailable.':i===1?(c.open||1)+' PRs still open.':'All merged. Only an earlier build was tested.'):'The summary omitted the retry decision. The patch changes retries. Decision — '+variants[i];
$('result').textContent='';
};
show();$('facts').onchange=show;
$('check').onclick=()=>{const i=$('facts').selectedIndex;$('result').textContent=($('answer').selectedIndex===i?'Correct. ':'Try again. ')+options[i]+'. '+(release?['A test on old code cannot verify the new code.','The stack is incomplete.','The old note cannot prove current status.']:['The restriction survived compaction.','The owner expanded the scope.'])[i]};
$('copy').onclick=async()=>{try{await navigator.clipboard.writeText($('prompt').textContent+' Choose one. '+options.join(' / '));$('result').textContent='Prompt copied.'}catch{$('result').textContent='Select the prompt above to copy it manually.'}};
$('save').onclick=()=>{const i=$('facts').selectedIndex,clone=document.documentElement.cloneNode(true);
clone.querySelector('#case').textContent=JSON.stringify({kind:c.kind,open:release&&i===1?(c.open||1):0,offline:release&&i===2,approved:!release&&i===1});
for(const id of ['answer','facts','result','prompt'])clone.querySelector('#'+id).textContent='';
const a=document.createElement('a');a.href=URL.createObjectURL(new Blob(['<!doctype html>'+clone.outerHTML],{type:'text/html'}));a.download='muster-variation.html';a.click();setTimeout(()=>URL.revokeObjectURL(a.href),1000)};
</script></html>`;
}
