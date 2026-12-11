import argparse,json,hashlib
from pathlib import Path
import numpy as np
import trimesh
from colisiones import pair
def run(path):
    s=trimesh.load(path,force='scene',process=False)
    fixed=['chasis','oruga_izquierda','oruga_derecha']
    moving=[n for n in s.graph.nodes_geometry if n not in fixed]
    tris={}
    for n in s.graph.nodes_geometry:
        t,k=s.graph[n];m=s.geometry[k];tris[n]=trimesh.transform_points(m.triangles.reshape(-1,3),t).reshape(-1,3,3)
    rows=[]
    for degrees in range(-180,181,5):
        a=np.deg2rad(degrees);r=np.array([[np.cos(a),0,np.sin(a)],[0,1,0],[-np.sin(a),0,np.cos(a)]])
        contacts=[];ground=[]
        for n in moving:
            t=tris[n]@r.T
            if t[:,:,1].min() < -1e-8:ground.append(n)
            for f in fixed:
                if (n,f)==('torreta','chasis'):continue
                b=tris[f]
                if np.any(t.min((0,1))>b.max((0,1))+1e-8) or np.any(b.min((0,1))>t.max((0,1))+1e-8):continue
                result=pair(t,b)
                if result['surface_contacts']:contacts.append({'pair':n+'/'+f,**result})
        rows.append({'yaw_deg':degrees,'contacts':contacts,'ground':ground})
    return {'model_sha256':hashlib.sha256(Path(path).read_bytes()).hexdigest(),'sample_step_deg':5,'samples':len(rows),'flagged_samples':sum(bool(r['contacts'] or r['ground']) for r in rows),'tested_pairs_per_pose':len(moving)*len(fixed)-1,'rows':rows,'limitations':['Rigid yaw only; arm pose fixed','Intentional turret/chassis interface excluded','Surface contacts only; no containment or continuous collision guarantee','No physical calibration']}
if __name__=='__main__':
    p=argparse.ArgumentParser();p.add_argument('glb');p.add_argument('out');a=p.parse_args();result=run(a.glb);Path(a.out).write_text(json.dumps(result,indent=2));print({k:v for k,v in result.items() if k!='rows'})
