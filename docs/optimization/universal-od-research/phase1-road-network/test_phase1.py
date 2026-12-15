import sqlite3
import unittest
from network import DB, XY, access, direction, choices, connect, split_overlay
from topology import Topology

class PhaseOne(unittest.TestCase):
    def test_access_evidence(self):
        for tags,expected in [({},'unknown'),({'motor_vehicle':'yes'},'allowed'),
                ({'access':'private'},'denied'),({'hgv':'no'},'conditional'),
                ({'access':'yes','maxheight':'3.5'},'conditional'),({'access':'no','motor_vehicle':'yes'},'allowed'),
                ({'access':'yes','motor_vehicle':'no'},'denied'),({'motorroad':'yes'},'unknown'),
                ({'motorroad':'yes','motor_vehicle':'yes'},'allowed'),
                ({'hgv:conditional':'no @ (07:00-19:00)'},'conditional'),
                ({'oneway':'reversible'},'missing')]:
            self.assertEqual(access({'highway':'primary',**tags},False)[0],expected)
        self.assertEqual(access({'highway':'primary','access':'yes'},True)[0],'conditional')
    def test_direction(self):
        self.assertEqual(direction({'oneway':'-1'}),2)
        self.assertEqual(direction({'junction':'roundabout'}),1)
        self.assertEqual(direction({'junction':'circular'}),3)
    def test_static_turns_and_grade(self):
        db=sqlite3.connect(':memory:')
        db.executescript("""create table seg(id,u,v,way,mask,status);
        create table way(id,state,reason);
        create table restriction(rule,from_way,via_node,to_way,supported);""")
        for sid,u,v,w in [(1,10,20,100),(2,20,30,200),(3,20,40,300),(4,50,60,400)]:
            db.execute("insert into seg values(?,?,?,?,1,'allowed')",(sid,u,v,w))
            db.execute("insert into way values(?,'allowed','explicit')",(w,))
        a,b,c,over=[dict(sid=i,direction=1,fraction=.5) for i in range(1,5)]
        for rule,target in [('only_straight_on',200),('no_right_turn',300)]:
            db.execute("delete from restriction")
            db.execute("insert into restriction values(?,100,20,?,1)",(rule,target))
            net=Topology(db,True)
            self.assertEqual(net.witness(a,b),[1,2])
            self.assertFalse(net.reaches(a,c));self.assertFalse(net.reaches(a,over))
            self.assertFalse(net.reaches(dict(a,fraction=.75),dict(a,fraction=.25)))
    def test_same_segment_real_index(self):
        with connect() as db:
            s=db.execute("select * from seg where status='allowed' and mask=3 limit 1").fetchone()
            self.assertIsNotNone(s)
            def at(t):
                x,y=s['ax']+t*(s['bx']-s['ax']),s['ay']+t*(s['by']-s['ay'])
                from pyproj.enums import TransformDirection
                lon,lat=XY.transform(x,y,direction=TransformDirection.INVERSE)
                return next(c for c in choices(db,lon,lat) if c['sid']==s['id'] and c['direction']==1)
            a,b=at(.25),at(.75)
            cut=split_overlay(db,dict(origin=a,destination=b))
            self.assertEqual(len(cut['arcs']),6)
            self.assertEqual(Topology(db,True).witness(a,b),[s['id']])
            self.assertAlmostEqual(a['fraction'],.25,places=6)
            self.assertAlmostEqual(b['fraction'],.75,places=6)
            self.assertRaises(ValueError,split_overlay,db,{'o':dict(a,direction=0)})
if __name__=='__main__':unittest.main()
