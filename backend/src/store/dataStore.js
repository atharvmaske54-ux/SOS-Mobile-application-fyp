const fs = require('fs');
const path = require('path');

const STORE_FILE = process.env.DATA_STORE_FILE || path.join(__dirname, '../database/db_store.json');

// Default initial state seeded with rich, realistic enterprise data
const INITIAL_STORE = {
  users: [],
  contacts: [],
  sosSessions: [],
  companionJourneys: [],
  liveShares: [],
  fakeCalls: [],
  alerts: [],
  incidents: [],
  colleges: [
    {
      id: 'col-uom',
      name: 'University of Mumbai',
      shortName: 'UoM',
      city: 'Mumbai',
      state: 'Maharashtra',
      icon: 'university',
      color: '#1E40AF',
      campuses: [
        {
          id: 'camp-uom-fort',
          name: 'Fort Heritage Campus',
          location: 'Fort, South Mumbai',
          latitude: 18.9298,
          longitude: 72.8333,
          radius: 800
        },
        {
          id: 'camp-uom-kalina',
          name: 'Kalina Vidyanagari Campus',
          location: 'Kalina, Santacruz East, Mumbai',
          latitude: 19.0734,
          longitude: 72.8631,
          radius: 1200
        }
      ],
      departments: [
        { id: 'dept-uom-law', name: 'Faculty of Law' },
        { id: 'dept-uom-sci', name: 'School of Science & Tech' }
      ],
      securityTeams: [
        { id: 'sec-uom-1', name: 'Fort Alpha Patrol', leader: 'Officer R. Sharma', contact: '+91 98200 11223' },
        { id: 'sec-uom-2', name: 'Kalina Night Squad', leader: 'Officer S. Patil', contact: '+91 98200 44556' }
      ],
      emergencyHotlines: [
        { title: 'Campus Emergency Helpline', phone: '+91 98200 00911', available: '24/7' },
        { title: 'Women Safety Cell', phone: '+91 98200 001091', available: '24/7' }
      ]
    },
    {
      id: 'col-iitb',
      name: 'Indian Institute of Technology Bombay',
      shortName: 'IITB',
      city: 'Mumbai',
      state: 'Maharashtra',
      icon: 'academic',
      color: '#047857',
      campuses: [
        {
          id: 'camp-iitb-powai',
          name: 'Powai Main Campus',
          location: 'Powai, Mumbai',
          latitude: 19.1334,
          longitude: 72.9133,
          radius: 1500
        }
      ],
      departments: [
        { id: 'dept-iitb-cs', name: 'Computer Science & Eng' }
      ],
      securityTeams: [
        { id: 'sec-iitb-1', name: 'Powai Quick Response Squad', leader: 'Chief K. Singh', contact: '+91 98200 77889' }
      ],
      emergencyHotlines: [
        { title: 'IITB Security Control Room', phone: '+91 22 2576 1100', available: '24/7' }
      ]
    }
  ]
};

const User = require('../models/User');
const Alert = require('../models/Alert');
const College = require('../models/College');
const SOS = require('../models/SOS');
const Companion = require('../models/Companion');
const Contact = require('../models/Contact');
const LiveShare = require('../models/LiveShare');
const FakeCall = require('../models/FakeCall');
const Incident = require('../models/Incident');
const { isMongoDBConnected } = require('../config/db');

const MODEL_MAP = {
  users: User,
  alerts: Alert,
  colleges: College,
  sosSessions: SOS,
  companionJourneys: Companion,
  contacts: Contact,
  liveShares: LiveShare,
  fakeCalls: FakeCall,
  incidents: Incident
};

// Collections whose MongoDB copy is the source of truth so users, contacts, SOS sessions,
// fake calls, journeys, live shares, incidents, and alerts survive a backend restart or redeploy.
const MONGO_SOURCE_OF_TRUTH = [
  'users',
  'contacts',
  'sosSessions',
  'companionJourneys',
  'liveShares',
  'fakeCalls',
  'incidents',
  'alerts'
];

class DataStore {
  constructor() {
    this.data = this.loadStore();
    this._syncingPromise = null;
    this._pendingWrites = new Set();
    this.syncPromise = this.initMongoSync();
  }

  loadStore() {
    try {
      if (fs.existsSync(STORE_FILE)) {
        const raw = fs.readFileSync(STORE_FILE, 'utf8');
        return JSON.parse(raw);
      }
    } catch (err) {
      console.error('[DataStore] Failed to load JSON file, falling back to initial store:', err.message);
    }
    return INITIAL_STORE;
  }

  saveStore() {
    const tmpFile = `${STORE_FILE}.${process.pid}.tmp`;
    try {
      const dir = path.dirname(STORE_FILE);
      if (!fs.existsSync(dir)) {
        fs.mkdirSync(dir, { recursive: true });
      }
      const json = JSON.stringify(this.data, null, 2);
      try {
        fs.writeFileSync(tmpFile, json, 'utf8');
        fs.renameSync(tmpFile, STORE_FILE);
      } catch (renameErr) {
        // Windows file locking during concurrent access: fall back to direct write.
        if (fs.existsSync(tmpFile)) {
          try { fs.unlinkSync(tmpFile); } catch {}
        }
        fs.writeFileSync(STORE_FILE, json, 'utf8');
      }
    } catch (err) {
      if (fs.existsSync(tmpFile)) {
        try { fs.unlinkSync(tmpFile); } catch {}
      }
      console.error('[DataStore] Failed to persist data to file:', err.message);
    }
  }

  async syncFromMongo() {
    return this.initMongoSync();
  }

  async flushPendingSync() {
    if (this._syncingPromise) {
      await this._syncingPromise.catch(() => {});
    }
    if (this._pendingWrites.size > 0) {
      await Promise.allSettled(Array.from(this._pendingWrites));
    }
  }

  async initMongoSync() {
    const uri = process.env.MONGO_URI;
    if (!uri || /YOUR_NEW_PASSWORD|NEW_PASSWORD|<.*>/i.test(uri)) return false;
    if (this._syncingPromise) return this._syncingPromise;

    this._syncingPromise = (async () => {
      // Wait up to ~15 s for the Atlas connection made in config/db.js.
      for (let i = 0; i < 30 && !isMongoDBConnected(); i++) {
        await new Promise(r => setTimeout(r, 500));
      }
      if (!isMongoDBConnected()) return false;

      try {
        // 1. Load persisted collections from Atlas, which wins over the local file on restart.
        for (const colName of MONGO_SOURCE_OF_TRUTH) {
          const docs = await MODEL_MAP[colName].find({}).lean();
          const byId = new Map((this.data[colName] || []).map(item => [item.id, item]));
          for (const doc of docs) {
            const { _id, __v, ...item } = doc;
            if (item && item.id) {
              byId.set(item.id, item);
            }
          }
          this.data[colName] = Array.from(byId.values());
        }
        this.saveStore();

        // 2. Upload anything that only exists locally (e.g. created while Atlas was offline).
        for (const [colName, Model] of Object.entries(MODEL_MAP)) {
          for (const item of this.data[colName] || []) {
            if (item && item.id) {
              await Model.findOneAndUpdate({ id: item.id }, item, { upsert: true }).catch(err => {
                console.warn(`[DataStore] Failed to upsert ${colName}/${item.id}:`, err.message);
              });
            }
          }
        }
        console.log('[DataStore]: Collections synchronized with MongoDB Atlas ✅');
        return true;
      } catch (e) {
        console.warn('[DataStore]: MongoDB sync failed, using local store:', e.message);
        return false;
      } finally {
        this._syncingPromise = null;
      }
    })();

    return this._syncingPromise;
  }

  get(collectionName) {
    return this.data[collectionName] || [];
  }

  set(collectionName, items) {
    this.data[collectionName] = items;
    this.saveStore();
    this.syncMongoBatch(collectionName, items);
  }

  find(collectionName, predicate) {
    return (this.data[collectionName] || []).find(predicate);
  }

  filter(collectionName, predicate) {
    return (this.data[collectionName] || []).filter(predicate);
  }

  push(collectionName, item) {
    if (!this.data[collectionName]) {
      this.data[collectionName] = [];
    }
    this.data[collectionName].unshift(item);
    this.saveStore();
    this.syncMongoItem(collectionName, item);
    return item;
  }

  update(collectionName, predicate, updateFn) {
    let updatedItem = null;
    if (this.data[collectionName]) {
      this.data[collectionName] = this.data[collectionName].map(item => {
        if (predicate(item)) {
          updatedItem = updateFn(item);
          return updatedItem;
        }
        return item;
      });
      this.saveStore();
      if (updatedItem) {
        this.syncMongoItem(collectionName, updatedItem);
      }
    }
    return updatedItem;
  }

  delete(collectionName, predicate) {
    if (this.data[collectionName]) {
      const toDelete = this.data[collectionName].filter(predicate);
      this.data[collectionName] = this.data[collectionName].filter(item => !predicate(item));
      this.saveStore();
      
      const Model = MODEL_MAP[collectionName];
      if (Model && isMongoDBConnected()) {
        toDelete.forEach(item => {
          if (item && item.id) {
            const p = Model.deleteOne({ id: item.id }).catch(err => {
              console.warn(`[DataStore] Failed to delete ${collectionName}/${item.id}:`, err.message);
            });
            this._trackWrite(p);
          }
        });
      }
    }
  }

  _trackWrite(promise) {
    this._pendingWrites.add(promise);
    promise.finally(() => this._pendingWrites.delete(promise));
    return promise;
  }

  async syncMongoItem(collectionName, item) {
    try {
      const Model = MODEL_MAP[collectionName];
      if (Model && isMongoDBConnected() && item && item.id) {
        const p = Model.findOneAndUpdate({ id: item.id }, item, { upsert: true, returnDocument: 'after' }).catch(err => {
          console.warn(`[DataStore] Failed to sync ${collectionName}/${item.id}:`, err.message);
        });
        await this._trackWrite(p);
      }
    } catch (e) {}
  }

  async syncMongoBatch(collectionName, items) {
    try {
      const Model = MODEL_MAP[collectionName];
      if (Model && isMongoDBConnected() && Array.isArray(items)) {
        for (const item of items) {
          if (item && item.id) {
            const p = Model.findOneAndUpdate({ id: item.id }, item, { upsert: true }).catch(err => {
              console.warn(`[DataStore] Failed to batch sync ${collectionName}/${item.id}:`, err.message);
            });
            await this._trackWrite(p);
          }
        }
      }
    } catch (e) {}
  }
}

module.exports = new DataStore();

