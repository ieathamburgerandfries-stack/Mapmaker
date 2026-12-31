import { merge, portable } from '../backup';
import { autoFile, filterMaps, floorOrder, floorTitle, Folder, foldersIn, isGround, nextFloor, outline, parseFloor, pathTo, within } from '../library';
import { onParkConnector, toParkConnector } from '../pcn';
import type { MapDoc } from '../types';

const map = (id: string, extra: Partial<MapDoc> = {}): MapDoc =>
  ({ id, name: id, kind: 'floorplan', image: `${id}.jpg`, width: 10, height: 10, controlPoints: [], nodes: [], edges: [], createdAt: Number(id.replace(/\D/g, '')) || 1, ...extra });
let n = 0;
const newId = () => `new${++n}`;

describe('folders inside folders', () => {
  const F: Folder[] = [{ id: 'pcn', name: 'PCN' }, { id: 'c', name: 'Central', parent: 'pcn' }, { id: 'ne', name: 'North East', parent: 'pcn' }, { id: 'm', name: 'Malls' }, { id: 'lost', name: 'Lost', parent: 'gone' }];
  test('paths, contents and choosing a place', () => {
    expect(pathTo(F, 'c').map((f) => f.name)).toEqual(['PCN', 'Central']);
    expect(foldersIn(F, null).map((f) => f.name)).toEqual(['Lost', 'Malls', 'PCN']); // one whose parent has gone is still reachable
    expect(outline(F, 'pcn').map((o) => o.folder.name)).toEqual(['Lost', 'Malls']); // cannot go inside itself
    expect(outline(F).find((o) => o.folder.id === 'c')!.depth).toBe(1);
    expect([...within(F, 'pcn')].sort()).toEqual(['c', 'ne', 'pcn']);
    expect(pathTo([{ id: 'a', name: 'A', parent: 'b' }, { id: 'b', name: 'B', parent: 'a' }], 'a')).toHaveLength(2); // a loop ends
  });
  test('searching a folder looks in the folders below it too', () => {
    const maps = [map('1', { name: 'Bishan sign', folder: 'c' }), map('2', { name: 'Bishan station', folder: 'm' })];
    expect(filterMaps(maps, F, 'bishan', 'pcn').map((m) => m.id)).toEqual(['1']);
    expect(filterMaps(maps, F, 'pcn', null).map((m) => m.id)).toEqual(['1']);
    expect(filterMaps(maps, F, '', 'pcn')).toEqual([]);
  });
  test('a backup brings its folders back inside each other', () => {
    const r = merge({ maps: [], folders: [{ id: 'x', name: 'PCN' }] }, { maps: [map('1', { folder: 'c' })], folders: F.slice(0, 2) });
    expect(pathTo(r.folders, r.maps[0].folder).map((f) => f.id)).toEqual(['x', 'c']);
  });
  test('files that exist only on this phone stay out of a backup, which only names its photos', () => {
    expect(portable(map('1', { source: { image: 'raw.jpg', width: 1, height: 1 }, plain: 'p.jpg', floor: '2' }))).toEqual({ ...map('1', { floor: '2' }), made: { photos: [{ id: 'raw', width: 1, height: 1 }] } });
  });
});

describe('floors', () => {
  test.each([['Level 2', '2'], ['funan_L3', '3'], ['2nd floor', '2'], ['Basement 1', 'B1'], ['B2', 'B2'], ['Ground floor', '1'], ['07', '7'], ['IMG_4021', null], ['Concourse', null], ['Hall 5B', null]])('%s', (text, floor) => expect(parseFloor(text)).toBe(floor));
  test('titles, order and which is the ground', () => {
    expect(['B1', '2', 'Concourse'].map(floorTitle)).toEqual(['Floor B1', 'Floor 2', 'Concourse']);
    expect(['2', 'Platform', 'B2', '1', 'B1'].sort((a, b) => floorOrder(a) - floorOrder(b))).toEqual(['B2', 'B1', '1', '2', 'Platform']);
    expect([isGround('1'), isGround('L1'), isGround('2'), isGround(undefined)]).toEqual([true, true, false, false]);
    expect(nextFloor([map('1', { building: 'Funan', floor: '1' })], 'FUNAN')).toBe('2');
  });
});

describe('filing by itself', () => {
  test('the second floor of a building makes its folder, and takes the first one in', () => {
    let maps = [map('1', { building: 'Funan', floor: '1' })], folders: Folder[] = [];
    ({ maps, folders } = autoFile('1', maps, folders, false, newId));
    expect(maps[0]).toMatchObject({ name: 'Funan: Floor 1' });
    expect(folders).toEqual([]);
    maps = [...maps, map('2', { building: 'funan ', floor: 'B1' })];
    ({ maps, folders } = autoFile('2', maps, folders, false, newId));
    expect(folders.map((f) => f.name)).toEqual(['Funan']);
    expect(maps.map((m) => [m.name, m.folder])).toEqual([['Floor 1', folders[0].id], ['Floor B1', folders[0].id]]);
  });
  test('what was named or filed by hand is left alone, and two plans of one floor stay apart', () => {
    const maps = [map('1', { building: 'Funan', floor: '1', filed: 'user', name: 'My favourite', folder: 'mine' }), map('2', { building: 'Funan', floor: '1' }), map('3', { building: 'Funan', floor: '1' })];
    const r = autoFile('3', maps, [{ id: 'mine', name: 'Mine' }], false, newId);
    expect(r.maps[0]).toEqual(maps[0]);
    expect(r.maps.slice(1).map((m) => m.name)).toEqual(['Floor 1', 'Floor 1 (2)']);
    expect(r.maps[1].folder).toBe(r.into);
  });
  test('a sign on the network goes into the PCN folder, made only once', () => {
    let r = autoFile('1', [map('1', { kind: 'outdoor' })], [], true, newId);
    expect(r.folders.map((f) => f.name)).toEqual(['PCN']);
    r = autoFile('2', [...r.maps, map('2', { kind: 'outdoor' })], r.folders, true, newId);
    expect(r.folders).toHaveLength(1);
    expect(r.maps[1].folder).toBe(r.folders[0].id);
    const user = map('3', { kind: 'outdoor', filed: 'user' });
    expect(autoFile('3', [user], [], true, newId).maps[0]).toBe(user);
  });
  test('knows which places are on the network', () => {
    expect(toParkConnector({ lat: 1.379, lng: 103.8764 })).toBeLessThan(40); // Ang Mo Kio Ave 5
    expect(toParkConnector({ lat: 1.4115, lng: 103.9045 })).toBeLessThan(40); // Punggol Waterway
    expect(toParkConnector({ lat: 1.3138, lng: 103.8159 })).toBeGreaterThan(500); // Botanic Gardens
    expect(onParkConnector('Punggol Park Connector', null)).toBe(true);
    expect(onParkConnector('Fort Canning Park', { lat: 1.2945, lng: 103.8462 })).toBe(false);
  });
});
