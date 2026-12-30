// The cities in the IndexedDB of the browser. Each city is one record, so a write
// that does not finish leaves the record of before.
import type { Save } from './engine';
import type { NewsEntry } from './news';

const DATABASE = 'oldcity2k';
/** Raise this when the stores change, and move the old records in `onupgradeneeded`. */
const VERSION = 1;
const [CITIES, MARKS] = ['cities', 'marks'];
const LAST = 'last';
/** The form of `CityRecord`. A record with a higher number comes from a newer page. */
export const FORMAT = 1;

export interface CityFacts {
  year: number;
  month: number;
  population: number;
  funds: number;
  difficulty: number;
}

export interface CityRecord extends Save, CityFacts {
  format: number;
  id: string;
  /** In the language of the player: the city file holds only ASCII. */
  name: string;
  /** Milliseconds since 1970. */
  savedAt: number;
  /** Where the screen looked. */
  place: { x: number; y: number; zoom: number } | null;
  /** What happened, the oldest first. Records from before stage 4b have none. */
  news?: NewsEntry[];
}

export class Store {
  private database: IDBDatabase | null = null;

  /** All cities, the last saved one first. */
  async list(): Promise<CityRecord[]> {
    const records = await this.run<CityRecord[]>('readonly', (cities) => cities.getAll());
    return records.filter(({ format }) => format <= FORMAT).sort((a, b) => b.savedAt - a.savedAt);
  }

  get(id: string): Promise<CityRecord | undefined> {
    return this.run<CityRecord | undefined>('readonly', (cities) => cities.get(id));
  }

  /** The city that was played last. */
  async last(): Promise<CityRecord | null> {
    const id = await this.run<string | undefined>('readonly', (_, marks) => marks.get(LAST));
    const record = id === undefined ? undefined : await this.get(id);
    return record && record.format <= FORMAT ? record : null;
  }

  /** While the database is open, the write is on its way when this returns: the page may go right after. */
  async put(record: CityRecord, playing: boolean): Promise<void> {
    await this.run('readwrite', (cities, marks) => {
      if (playing) marks.put(record.id, LAST);
      return cities.put(record);
    });
  }

  async remove(id: string): Promise<void> {
    await this.run('readwrite', (cities) => cities.delete(id));
  }

  /** Safari sometimes loses its connection while the page is hidden, so a failed call gets a second try. */
  private async run<Result>(mode: IDBTransactionMode, work: (cities: IDBObjectStore, marks: IDBObjectStore) => IDBRequest): Promise<Result> {
    try {
      return await this.attempt<Result>(this.database ?? (await this.connect()), mode, work);
    } catch (error) {
      if (error instanceof DOMException && error.name === 'QuotaExceededError') throw error;
      this.database?.close();
      this.database = null;
      return this.attempt<Result>(await this.connect(), mode, work);
    }
  }

  private attempt<Result>(database: IDBDatabase, mode: IDBTransactionMode, work: (cities: IDBObjectStore, marks: IDBObjectStore) => IDBRequest): Promise<Result> {
    return new Promise((resolve, reject) => {
      const transaction = database.transaction([CITIES, MARKS], mode);
      const request = work(transaction.objectStore(CITIES), transaction.objectStore(MARKS));
      // a page that goes away does not wait for the answer of `put`, and without this nothing would be written
      if (mode === 'readwrite') transaction.commit();
      transaction.oncomplete = () => resolve(request.result as Result);
      transaction.onabort = transaction.onerror = () => reject(transaction.error ?? request.error ?? new Error('IndexedDB'));
    });
  }

  private connect(): Promise<IDBDatabase> {
    return new Promise((resolve, reject) => {
      const request = indexedDB.open(DATABASE, VERSION);
      request.onupgradeneeded = () => {
        request.result.createObjectStore(CITIES, { keyPath: 'id' });
        request.result.createObjectStore(MARKS);
      };
      request.onsuccess = () => {
        const database = request.result;
        this.database = database;
        const lost = (): void => {
          if (this.database === database) this.database = null;
        };
        database.onclose = lost;
        // a newer page in another tab changes the stores
        database.onversionchange = () => {
          database.close();
          lost();
        };
        resolve(database);
      };
      request.onerror = () => reject(request.error);
      request.onblocked = () => reject(new Error('IndexedDB is blocked'));
    });
  }
}
