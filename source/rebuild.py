from pathlib import Path
import json,subprocess
p=Path(__file__).resolve().parent
current=(p.parent/'index.html').read_text('utf-8')
marker='window.EMBED_V5='
payload,_=json.JSONDecoder().raw_decode(current[current.index(marker)+len(marker):])
subprocess.run(['node',str(p/'node_modules/esbuild/bin/esbuild'),str(p/'game_src.js'),'--bundle','--format=iife','--minify','--outfile='+str(p/'bundle.js')],check=True)
bundle=(p/'bundle.js').read_text('utf-8').replace('</script','<\\/script')
html=(p/'template.html').read_text('utf-8').replace('/*__EMBED_ASSET__*/','window.EMBED_V5='+json.dumps(payload,ensure_ascii=False,separators=(',',':'))+';').replace('/*__BUNDLE__*/',bundle)
(p.parent/'index.html').write_text(html,'utf-8')
print('Rebuilt',p.parent/'index.html')
