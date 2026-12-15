import sys
from pathlib import Path
from audit22 import index,read
def test_input(rows):
    assert len(index(rows))==7128
    for broken in (rows[1:],rows[:-1]+rows[:1],rows+[rows[-1]]):
        try:index(broken)
        except AssertionError:continue
        raise AssertionError('invalid ledger accepted')
if __name__=='__main__':test_input(read(Path(sys.argv[1])))

