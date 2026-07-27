import { PrismaClient } from '@prisma/client';
const p = new PrismaClient();
const cid='cmru54w1403ijk53w1efcg620';
const origAssets = await p.asset.findMany({ where:{campaignId:cid, classifiedBy:'reviewer:original'}, select:{studentId:true, path:true} });
console.log('Job da "dung anh goc":', origAssets.length);
let done=0, pending=0;
for(const a of origAssets){
  const job = await p.generationJob.findFirst({ where:{campaignId:cid, studentId:a.studentId, slot:{not:'BANNER'}}, select:{ outputs:{orderBy:{createdAt:'desc'},take:1,select:{path:true}}, sourceAssetId:true } });
  const src = a.path;
  if(job?.outputs[0]?.path === src) done++; else pending++;
}
console.log('Da va (output = anh goc):', done, '| chua va:', pending);
await p.$disconnect();
