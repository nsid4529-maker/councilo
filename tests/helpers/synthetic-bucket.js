// In-memory test storage only. No filesystem, network or real credentials.
export class SyntheticBucket {
 objects=new Map();serial=0;
 async get(key){const item=this.objects.get(key);return item?{etag:item.etag,size:Buffer.byteLength(item.value),text:async()=>item.value}:null;}
 async put(key,value,{onlyIf}){const old=this.objects.get(key);if((onlyIf.etagDoesNotMatch==='*'&&old)||(onlyIf.etagMatches!==undefined&&old?.etag!==onlyIf.etagMatches))return null;const etag=`synthetic-${++this.serial}`;this.objects.set(key,{etag,value});return{etag};}
}
export const syntheticEnvironment=()=>({VAULT_BUCKET:new SyntheticBucket(),VAULT_ENCRYPTION_KEY:Buffer.from(crypto.getRandomValues(new Uint8Array(32))).toString('base64'),OPENAI_API_KEY:'synthetic-placeholder-never-networked'});
