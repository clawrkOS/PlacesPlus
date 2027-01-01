/* Account-scoped route fixture. No real browser session or external network. */
const assert=require('node:assert/strict');
const {test}=require('node:test');
const {pruneTripLegs}=require('../trip-boards.js');
const routeTools=require('../trip-routes.js');
const ids=['alpha','beta','gamma','delta'];
const refs=ids.map(spotId=>({country:'Japan',spotId}));
const leg=(from,to,mode,waypoints=[])=>({from,to,mode,waypoints});
test('trip normalization leaves legacy trips untouched and prunes only nonadjacent explicit legs',()=>{
 const legacy={id:'old',name:'Legacy',places:refs};
 assert.equal(pruneTripLegs(legacy,routeTools),legacy);
 const previous={...legacy,legs:[leg(refs[0],refs[1],'train',[{lat:35.5,lng:139.5}]),leg(refs[1],refs[2],'flight'),leg(refs[2],refs[3],'boat')]};
 const changed=pruneTripLegs({...previous,places:[refs[0],refs[1],refs[3],refs[2]]},routeTools);
 assert.deepEqual(changed.legs,[previous.legs[0]]);
 assert.equal(previous.legs.length,3);
});
