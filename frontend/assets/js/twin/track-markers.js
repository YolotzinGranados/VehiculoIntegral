// Visual tread markers on the calibrated V6 capsule. No physical telemetry.
// Local SCAD axes: X forward, Y across the track, Z up.
export function capsulePoint(distance, halfStraight, radius) {
  if (![distance,halfStraight,radius].every(Number.isFinite)||halfStraight<=0||radius<=0) throw Error('Invalid track');
  const straight=2*halfStraight, arc=Math.PI*radius, perimeter=2*(straight+arc);
  let s=((distance%perimeter)+perimeter)%perimeter;
  if(s<straight) return {x:-halfStraight+s,z:radius,angle:0};
  s-=straight;
  if(s<arc){const a=s/radius;return {x:halfStraight+radius*Math.sin(a),z:radius*Math.cos(a),angle:-a};}
  s-=arc;
  if(s<straight)return {x:halfStraight-s,z:-radius,angle:-Math.PI};
  s-=straight;
  const a=s/radius;
  return {x:-halfStraight-radius*Math.sin(a),z:-radius*Math.cos(a),angle:-Math.PI-a};
}
export function createTrackMarkers(THREE,model) {
  const sides=['oruga_izquierda','oruga_derecha'];
  const nodes=sides.map(n=>model.getObjectByName(n));
  if(nodes.some(n=>!n))return null;
  const specs=nodes.map(node=>{
    // V6 uses a mesh directly on each named node; no world-axis inference.
    if(!node.isMesh||!node.geometry)return null;
    node.geometry.computeBoundingBox();
    const b=node.geometry.boundingBox, size=b.getSize(new THREE.Vector3()), center=b.getCenter(new THREE.Vector3());
    if(Math.abs(size.x-.07)>.001||Math.abs(size.y-.015)>.001||Math.abs(size.z-.0177)>.002)return null;
    return {node,size,center};
  });
  if(specs.some(s=>!s))return null;
  const entries=specs.map(({node,size,center})=>{
    const radius=size.z/2+.00035, halfStraight=size.x/2-radius+.00035;
    const perimeter=4*halfStraight+2*Math.PI*radius;
    const count=28;
    const geometry=new THREE.BoxGeometry(.0016,size.y*.86,.00055);
    const material=new THREE.MeshStandardMaterial({color:0x525960,roughness:.9,metalness:0});
    const mesh=new THREE.InstancedMesh(geometry,material,count);
    mesh.name='demonstracion_banda_'+node.name;
    mesh.castShadow=false;mesh.receiveShadow=true;mesh.frustumCulled=false;
    node.add(mesh);
    return {mesh,center,radius,halfStraight,perimeter,count};
  });
  const transform=new THREE.Object3D();
  function apply(left,right) {
    entries.forEach((e,i)=>{
      const distance=i===0?left:right;
      for(let k=0;k<e.count;k++){
        const point=capsulePoint(k*e.perimeter/e.count+distance,e.halfStraight,e.radius);
        transform.position.set(e.center.x+point.x,e.center.y,e.center.z+point.z);
        transform.rotation.set(0,-point.angle,0);
        transform.updateMatrix();
        e.mesh.setMatrixAt(k,transform.matrix);
      }
      e.mesh.instanceMatrix.needsUpdate=true;
    });
  }
  apply(0,0);
  return {apply};
}
