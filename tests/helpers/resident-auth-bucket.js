import {SyntheticBucket} from './synthetic-bucket.js';
// Implements only the documented R2 list/delete shape; all records remain synthetic and in memory.
export class SyntheticAuthBucket extends SyntheticBucket {
  lists = [];
  deleted = [];
  async list({prefix = '', limit = 1000, cursor = ''}) {
    this.lists.push({prefix, limit, cursor});
    const keys = [...this.objects.keys()].filter(key => key.startsWith(prefix) && key > cursor).sort();
    const selected = keys.slice(0, limit);
    return {objects:selected.map(key => ({key})), truncated:keys.length > limit,
      ...(keys.length > limit ? {cursor:selected.at(-1)} : {})};
  }
  async delete(key) {this.deleted.push(key); this.objects.delete(key);}
}
