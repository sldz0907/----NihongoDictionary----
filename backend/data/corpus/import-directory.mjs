import path from 'node:path';
import fs from 'node:fs';
import crypto from 'node:crypto';
import {spawnSync} from 'node:child_process';
import {read} from './dictionary-pipeline.mjs';
const [directory,...args]=process.argv.slice(2);
if(!directory) throw Error('Usage: node backend/data/corpus/import-directory.mjs <corpus-directory> [--dry-run]');
const manifest=read(path.join(directory,'manifest.json'));
for(const file of manifest.files){
 if(path.basename(file)!==file) throw Error('Invalid manifest path');
 const actual=crypto.createHash('sha256').update(fs.readFileSync(path.join(directory,file))).digest('hex');
 if(!manifest.fileChecksums || manifest.fileChecksums[file]!==actual) throw Error('Corpus incomplete or modified. Rebuild before import: '+file);
}
const dotnet=process.env.DOTNET_EXE || 'dotnet';
const project=new URL('../../src/Kotoba.Import/Kotoba.Import.csproj',import.meta.url);
const {fileURLToPath}=await import('node:url');
const build=spawnSync(dotnet,['build',fileURLToPath(project),'-c','Release','--nologo'],{stdio:'inherit',windowsHide:true});
if(build.status!==0) process.exit(build.status||1);
const dll=fileURLToPath(new URL('../../src/Kotoba.Import/bin/Release/net10.0/Kotoba.Import.dll',import.meta.url));
if(!args.includes('--dry-run')) {
 const migrate=spawnSync(dotnet,[dll,'migrate'],{stdio:'inherit',windowsHide:true});
 if(migrate.status!==0) process.exit(migrate.status||1);
}
for(const file of manifest.files){
 if(path.basename(file)!==file || !file.endsWith('.json')) throw Error('Invalid manifest filename');
 const result=spawnSync(dotnet,[dll,'import',path.resolve(directory,file),...(args.includes('--dry-run')?['--dry-run']:[])],{stdio:'inherit',windowsHide:true});
 if(result.status!==0){console.error(`Stopped at ${file}; successful batches retained. Rerun to resume.`);process.exit(result.status||1);}
}
