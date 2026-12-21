const test=require('node:test');
const assert=require('node:assert/strict');
const {parseComparison}=require('../src/compare');
const {comparisonPath}=require('../src/compare-view-data');
const source='G90\nM83\n;LAYER:0\nG1 Z0.2\nG1 X10 E1 F1200\nG1 Y10 E1\n;LAYER:1\nG1 Z0.4\nG1 X0 E1\n';
function paths(a,b) {const result=parseComparison(a,b,0);return result.paths.map((p,i)=>({...p,classes:result.comparison.classes[i]}));}
test('overlay deduplicates common paths and preserves full bead fields and source lines',()=>{
  const p=paths(source,source),merged=comparisonPath(p);
  assert.equal(merged.segmentCount,p[0].segmentCount);
  assert.deepEqual(merged.positions,p[0].positions);
  assert.deepEqual(merged.displayWidths,p[0].displayWidths);
  assert.deepEqual(merged.dimensionSources,p[0].dimensionSources);
  assert.deepEqual(merged.lines,p[0].lines);
  assert.ok(merged.layers.every(l=>l.widthRange&&l.heightRange));
  assert.ok([...merged.sides].every(side=>side===0));
});
test('overlay aligns different layer heights while A and B retain their original order',()=>{
  const p=paths(source,source.replace('Z0.4','Z0.6').replace('X10 E1','X10 E2'));
  const merged=comparisonPath(p);
  assert.deepEqual(merged.layers.map(l=>l.z),[0.2,0.4,0.6]);
  assert.equal(merged.layers[0].start,0);
  assert.equal(merged.layers.at(-1).end,merged.segmentCount);
  for(let i=1;i<merged.layers.length;i++) assert.equal(merged.layers[i-1].end,merged.layers[i].start);
  for(const side of [0,1]) {
    const individual=comparisonPath(p,side?'b':'a');
    assert.equal(individual.positions,p[side].positions);
    assert.equal(individual.eventIndices,p[side].eventIndices);
    assert.ok([...individual.sides].every(s=>s===side));
  }
  for(let i=0;i<merged.segmentCount;i++) {
    const side=merged.sides[i],line=merged.lines[i];
    assert.ok([...p[side].lines].includes(line));
    assert.equal(merged.sourceFeatures[merged.sourceTypes[i]].type,merged.types[i]===9?merged.sourceFeatures[merged.sourceTypes[i]].type:merged.types[i]);
  }
});

test('motion markers follow their original segment, not the next retained segment',()=>{
  const wipe='G90\nM83\n;LAYER:0\nG1 Z0.2\n;TYPE:Outer wall\nG1 X10 E1 F1200\n;WIPE_START\nG1 X9 E-.2\n;WIPE_END\nG1 X20 E1\n';
  // Common events are deduplicated independently from the next path;
  // a changed wipe followed by a common extrusion retains its source section.
  for(const other of [wipe.replace('X20 E1','X20 E2'),wipe.replace('X10 E1','X11 E1')]) {
    const p=paths(wipe,other),merged=comparisonPath(p);
    const expected=[];
    p.forEach(data=>{
      for(let i=0;i<data.eventCount;i++) {
        const kind=data.eventKinds[i],index=data.eventIndices[i]-1;
        if(kind===2||kind===3)
          expected.push(JSON.stringify([kind,...data.eventPositions.subarray(i*3,i*3+3),...(kind===2?data.positions.subarray(index*6,index*6+6):[])]));
      }
    });
    const actual=[];
    for(let i=0;i<merged.eventCount;i++) {
      const kind=merged.eventKinds[i];
      if(kind!==2&&kind!==3) continue;
      actual.push(JSON.stringify([kind,...merged.eventPositions.subarray(i*3,i*3+3),...(kind===2?merged.eventPathPositions.subarray(i*6,i*6+6):[])]));
      if(kind===2) assert.deepEqual(merged.eventPathPositions.subarray(i*6+3,i*6+6),merged.eventPositions.subarray(i*3,i*3+3));
    }
    assert.ok(expected.length>0);
    assert.deepEqual(actual.sort(),[...new Set(expected)].sort());
  }
});

test('E-only retract and resume markers survive even when all paths are common',()=>{
  const prefix='G90\nM83\n;LAYER:0\nG1 Z0.2\n;TYPE:Outer wall\nG1 X10 E1 F1200\n';
  const a=prefix+'G1 E-.5\nG1 E.5\nG0 X20\nG1 X30 E1\n';
  const b=prefix+'G0 X20\nG1 E-.5\nG1 E.5\nG1 X30 E1\n';
  const p=paths(a,b),merged=comparisonPath(p);
  assert.ok(p.every(data=>[...data.classes].every(k=>k===0)));
  for(const kind of [0,1]) {
    const xs=[];
    for(let i=0;i<merged.eventCount;i++) if(merged.eventKinds[i]===kind) {
      xs.push(merged.eventPositions[i*3]);
      assert.equal(merged.eventLayers[i],0);
      assert.ok(merged.eventIndices[i]>=0&&merged.eventIndices[i]<=merged.segmentCount);
    }
    assert.deepEqual(xs.sort((a,b)=>a-b),[10,20]);
  }
});

test('event deduplication preserves repeated same-file retracts and layer-end events',()=>{
  const a=source+'G1 E-.5\nG1 E.5\nG1 E-.5\nG1 E.5\n';
  const p=paths(a,a),merged=comparisonPath(p);
  for(const kind of [0,1]) assert.equal([...merged.eventKinds].filter(k=>k===kind).length,2);
  for(let i=0;i<merged.eventCount;i++) {
    const layer=merged.layers[merged.eventLayers[i]];
    assert.ok(merged.eventIndices[i]>=layer.start&&merged.eventIndices[i]<=layer.end);
  }
});
