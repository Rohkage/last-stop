// Where things happen on each map, and what the pilot says about it. The scenery itself is built in world.js and hospital.js.
import * as THREE from 'three';
const V = (x, y, z) => new THREE.Vector3(x, y, z);

export const SITES = {
  station: {
    name: 'Last Stop', about: 'A gas station crossroads, with a motel down the road.', best: 'bestTime', start: [0, 0, 8], bosses: ['boss', 'bloater'],
    hide: [[V(-17.1, 0.38, -15.2), 'on the porch of the blue house'], [V(-24.5, 0, 16.4), 'outside the red barn'], [V(-22, 0.09, 22), 'inside the red barn'], [V(33, 0, 21), 'under the water tower'], [V(14, 0.09, -28.4), 'at the back of the gas station shop'], [V(20.4, 0, 15), 'in the graveyard'], [V(31.5, 0, -4.4), 'behind the red van on the east road'], [V(-16.4, 0.09, 82.2), 'in a room at the motel, south down the road'], [V(-15, 0.09, 66), 'in the motel office, south down the road'], [V(13, 0.06, 76), 'in the motel pool, south down the road']],
    nests: [[V(-8.5, 0, 77), 'in the motel car park, south down the road'], [V(-20, 0, 12), 'in front of the red barn'], [V(25, 0, 14), 'by the graveyard'], [V(20, 0, -10.5), 'at the gas station']],
    drops: [[V(-8, 0, 74), 'on the motel car park'], [V(-20, 0, -7), 'by the blue house'], [V(-11.5, 0, 14), 'in the field by the barn'], [V(26, 0, 4), 'on the east road']],
    fires: [V(-6.3, 0, 3), V(6.9, 0, -3.3), V(4.7, 0, 13)], base: V(14.2, 0.07, -21.2), pad: V(0, 0.05, 1.2), helps: V(0, 0, 7), cam: [-7.5, 1.7, 11.5],
    loot: [[12.2, -25, 1.57], [22.3, -29.3, 0], [26.2, -24.6, -1.57], [-26.7, 24.6, 1.57], [-17.4, 21, -1.57], [-22.5, 26.6, 3.14], [-19.4, 79.3, 1.57], [-14.6, 77.3, -1.57], [-17, 74, 0], [-19.4, 65.2, 1.57], [-24.3, -15.4, 0], [31.4, 23.4, 3.6], [24.8, 27, 3.14], [18.6, 77, -1.57], [18.6, 87.8, 2.6], [8.9, 61.6, -1.2], [-34, 8.2, 3.14], [35.5, -5, -1.2]],
    find: { smg: [[16.8, -25.2], [-24, 25.4], [-23.5, 4.6], [-28, 5.2], [-22, -1.5]], sniper: [[-16.8, 77.4], [13, 80], [31, -9], [28.5, -5.5], [22, 8]] },
    roofed: (x, z, y) => Math.abs(x - 17) < 6.5 && Math.abs(z + 14.6) < 3.5 && y < 4, // under the canopy
    hard: (x, z, y) => y > 0.3 || Math.abs(z) < 4.9 || Math.abs(x) < 4.4 && z > 0 || x < -4 && x > -20 && z > 62 && z < 90 || x > 7.5 && x < 18.5 && z > 67 && z < 85 || x > 5.5 && x < 32.5 && z > -31 && z < -7,
    say: {
      hello: 'Rescue Two to anyone at Last Stop. We can land at the crossroads, but we need your help first.', fires: 'Our pilot cannot see the crossroads in this. Light the three oil drums around it.', drop: at => `We are dropping supplies ${at}. Stay close and guard them until the lock opens.`,
      power: 'That is enough fuel. Get it into the generator at the gas station.', hold: ['We hear you, Last Stop! Helicopter is lifting off now.', 'Every dead thing in the valley heard that call too. Stay alive.'], boss: 'Something huge is heading for you. We cannot land with that thing near the crossroads!', land: 'We are at the crossroads. Get on board, now!'
    },
    wave: 'Hold the crossroads', first: 'They are coming out of the ground', firesDo: ['light the drum', 'Light the signal fires', 'lit', 'Signal fires lit', 'Oil drum'], dropDo: ['Guard the supply drop', 'Supply drop'], powerDo: ['Fuel the generator', 'At the gas station', 'fuel the generator'], landAt: 'at the crossroads'
  }
};
SITES.hospital = {
  name: 'St. Mercy Hospital', about: 'Dark wards, no way round, and a lift to the roof.', best: 'bestTime-hospital', start: [-28.5, 0.05, 0], face: -1.571, bosses: ['matron', 'bloater'], indoor: true, wall: { z0: 45 }, roof: [0, 0.05, 63.4], lift: V(30.6, 0, 0),
  hide: [[V(-29, 0.05, -5), 'in the ward, just past the beds'], [V(-17, 0.05, -19.4), 'in the far corner of the ward'], [V(0, 0.05, -16.6), 'behind the reception desk'], [V(23, 0.05, -11.5), 'in the laboratory'], [V(29.5, 0.05, -19.4), 'at the back of the dispensary'], [V(-26, 0.05, 16.8), 'by the canteen counter'], [V(-3, 0.05, 13), 'in the operating theatre'], [V(3.2, 0.05, 15.6), 'in intensive care'], [V(12, 0.05, 18.6), 'at the south end of the east corridor']],
  nests: [[V(-23, 0, -13), 'in the ward'], [V(23, 0, -5), 'in the laboratory'], [V(-22, 0, 11.6), 'in the canteen'], [V(0, 0, -6), 'in reception']],
  drops: [[V(-21, 0.05, 12), 'in the canteen'], [V(4.4, 0.05, 15), 'in intensive care'], [V(23, 0.05, -11.4), 'in the laboratory'], [V(-25, 0.05, -13.6), 'in the ward']],
  fires: [V(-21, 0, -20.76), V(-9.76, 0, -19), V(5, 0, 20.76)], turn: [0, 1.571, 3.142], base: V(21, 0.05, 15.4), pad: V(0, 0.08, 76), helps: V(0, 0, 70), cam: [-9.5, 2.2, 88],
  loot: [[-31.3, -4.2, 1.57], [-24, -20.3, 0], [-15.1, -4, -1.57], [-9.3, -10.6, 1.57], [9.3, -10.6, -1.57], [3, -20.2, 0], [15.2, -16, 1.57], [31.3, -4.4, -1.57], [23, -20.3, 0], [-31.3, 5, 1.57], [-15.1, 5, -1.57], [-31.3, 17, 1.57], [-0.6, 5, -1.57], [-9.3, 16.4, 1.57], [9.4, 9, -1.57], [0.7, 12, 1.57], [15.2, 15, 1.57], [31.3, 3.6, -1.57]],
  find: { smg: [[-17, -16], [-7.5, 11.5], [2.4, 5], [22, -16.6]], sniper: [[-16.4, 14], [29.5, -8], [-29.5, 15.4], [18.5, 18]] },
  roofed: () => false, hard: () => true,
  draw: c => { c.fillStyle = '#46505a'; c.fillRect(-32, -21, 64, 42); c.fillRect(-17, 58, 34, 36); c.fillStyle = '#5b666f'; c.fillRect(-32, -2.5, 64, 5); c.fillRect(-14.5, -21, 4.5, 42); c.fillRect(10, -21, 4.5, 42); c.beginPath(); c.arc(0, 76, 5, 0, 7); c.fill(); },
  say: {
    hello: 'Rescue Two to St. Mercy. We can take you off the roof, but the lift has no power. Get it running.', fires: 'The breakers tripped when the mains went. Reset all three, or the generator will have nothing to feed.', drop: at => `There is a locked medical crate ${at}. Hold the button, stay close, and expect company.`,
    power: 'That is everything. The generator is in the plant room, south-east corner.', lift: ['Copy, St. Mercy! The lift has power. It is at the east end of the long corridor.'], hold: ['Helicopter is on its way to your roof.', 'They can climb. Watch the edges.'], boss: 'Something is coming up the outside of the building. We cannot land until you deal with it!', land: 'We are over the pad. Get on board, now!'
  },
  wave: 'Watch the windows', first: 'They heard you come in', firesDo: ['reset the breaker', 'Reset the breakers', 'reset', 'Breakers reset', 'Breaker'], dropDo: ['Guard the medical crate', 'Medical crate'], powerDo: ['Start the generator', 'In the plant room', 'start the generator'], landAt: 'on the roof'
};
