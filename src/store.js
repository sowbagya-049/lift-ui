import { useEffect, useState } from 'react';
export function useStored(key, initial) {
  const [value, set] = useState(() => {
    try { return JSON.parse(localStorage.getItem(key)) ?? initial; } catch { return initial; }
  });
  useEffect(() => { try { localStorage.setItem(key, JSON.stringify(value)); } catch { /* storage blocked */ } }, [key, value]);
  return [value, set];
}
export const PLACES = [
  { id: 1, name: 'Home', address: 'Flat 502, Block A, Green Residency', up: '5', down: 'G', car: 'P1', approved: true, alert: true, lifts: 2, maxPeople: 8, maxKg: 630 },
  { id: 2, name: 'Office', address: '3rd floor, Tech Park Tower 2', up: '3', down: 'G', car: 'P1', approved: true, alert: true, lifts: 4, maxPeople: 13, maxKg: 1000 },
  { id: 3, name: "Parents' home", address: 'Flat 201, Lake View Apartments', up: '2', down: 'G', car: 'P1', approved: false, alert: false, lifts: 1, maxPeople: 6, maxKg: 450 }
];
export const NAMES = { R: 'Rooftop garden', '5': 'My flat', '4': 'Flats 401 to 404', '3': 'Gym', '2': 'Flats 201 to 204', '1': 'Flats 101 to 104', G: 'Reception', P1: 'Car parking' };
