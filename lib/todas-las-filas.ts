/** Reads every row of a query in pages of 1000: the database returns at most 1000 rows per request and cuts the rest without warning.
 *  `build` must create the query again each time and include an `.order(...)` on a unique column so pages do not repeat or skip rows. */
export async function todasLasFilas<T>(build:()=>{range:(from:number,to:number)=>PromiseLike<{data:T[]|null;error:{message:string}|null}>},paso=1000):Promise<{data:T[];error:{message:string}|null}>{
 const out:T[]=[];
 for(let desde=0;;desde+=paso){
  const {data,error}=await build().range(desde,desde+paso-1);
  if(error)return {data:out,error};
  out.push(...(data||[]));
  if(!data||data.length<paso)return {data:out,error:null};
 }
}
