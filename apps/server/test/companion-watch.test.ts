import {it,expect} from '@vibench/test-kit';
import {summarize} from '../src/cli/companion-watch.ts';
it('does not classify sleep or a gap in local polling as a relay disconnect',()=>{
  const rows=[true,false,true,false,true].map((online,i)=>({at:[10,60010,120010,300010,360010][i]!,online,active:i===0}));
  expect(summarize(rows)).toEqual({samples:5,drops:1,busy:60000,offline:120000,gaps:[180000],recovery:[60000]});
});
