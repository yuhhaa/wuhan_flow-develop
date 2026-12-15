"""Reproduce the sealed PE byte-for-byte without modifying the loaded DLL."""
import hashlib
import json
import os
from pathlib import Path
import subprocess
from tempfile import TemporaryDirectory
HERE=Path(__file__).resolve().parent

def main():
    expected=(HERE/'native.sha256').read_text().strip()
    version=subprocess.check_output(['g++','--version'],text=True).splitlines()[0]
    with TemporaryDirectory(prefix='wuhan-native-') as tmp:
        # MinGW records the original linker product name inside the PE export directory.
        target=Path(tmp)/'labels-final.dll'
        subprocess.run(['g++','-std=c++17','-O3','-shared','-static','-Wl,--image-base,0x38c6b0000',
                        '-o',str(target),'shortest.cpp'],cwd=HERE,env=dict(os.environ,SOURCE_DATE_EPOCH='1797003759'),check=True)
        rebuilt=hashlib.sha256(target.read_bytes()).hexdigest()
    loaded=hashlib.sha256((HERE/'phase22-search.dll').read_bytes()).hexdigest()
    assert rebuilt==loaded==expected
    record=dict(compiler=version,rebuildSha256=rebuilt,installedSha256=loaded)
    (HERE/'evidence/native-rebuild.json').write_text(json.dumps(record,indent=2),'utf8')
    print(rebuilt)
if __name__=='__main__':main()

