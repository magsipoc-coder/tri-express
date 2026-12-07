// Barangays of Mamburao, Occidental Mindoro (order matters: fare = base + hops * per-hop)
const BARANGAYS = [
  'Balansay', 'Fatima (Tii)', 'Payompon', 'San Luis (Ligang)',
  'Talabaan', 'Tangkalan', 'Tayamaan',
  'Poblacion 1', 'Poblacion 2', 'Poblacion 3', 'Poblacion 4',
  'Poblacion 5', 'Poblacion 6', 'Poblacion 7', 'Poblacion 8',
];

const BASE_FARE = 15;
const FARE_PER_HOP = 5;

// 30 drivers, 2 per barangay: [name, rating]
const DRIVER_NAMES = [
  ['Ramon Cruz', 4.8], ['Liza Fernandez', 4.5],
  ['Noel Villanueva', 4.7], ['Jun Mercado', 4.4],
  ['Rey Dizon', 4.9], ['Aldrin Panganiban', 4.3],
  ['Bong Magsino', 4.6], ['Edwin Manalo', 4.2],
  ['Dante Castillo', 4.7], ['Nestor Abad', 4.5],
  ['Romeo Salazar', 4.8], ['Efren Macaraeg', 4.1],
  ['Cesar Lumbao', 4.6], ['Arnel Gutierrez', 4.4],
  ['Joel Bautista', 4.9], ['Mario Aquino', 4.5],
  ['Rolly Dimaano', 4.3], ['Tony Evangelista', 4.7],
  ['Gil Mendoza', 4.6], ['Ferdie Ramos', 4.2],
  ['Lito Policarpio', 4.8], ['Orly Sandoval', 4.4],
  ['Boyet Hernandez', 4.7], ['Danny Villar', 4.5],
  ['Pepito Navarro', 4.3], ['Ariel Torres', 4.9],
  ['Vic Santiago', 4.6], ['Manny Rosales', 4.4],
  ['Carlo Pascual', 4.7], ['Dodong Ilagan', 4.5],
];

const DRIVERS = DRIVER_NAMES.map(([name, rating], i) => ({
  full_name: name,
  id_card_number: `ID-${1001 + i}`,
  plate_number: `MB-${1001 + i}`,
  rating,
  assigned_barangay: BARANGAYS[Math.floor(i / 2)],
}));

module.exports = { BARANGAYS, BASE_FARE, FARE_PER_HOP, DRIVERS };
