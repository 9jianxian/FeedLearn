import {Menu,type MenuItem} from "nsh/desktop";
import {iconSource,type Glyph} from "../Art";

export type MenuAction=Omit<Exclude<MenuItem,{type:"separator"}>,"submenu">&{
  glyph?:Glyph;
  group?:string;
  submenu?:readonly Choice[];
};
type Choice=MenuAction|false|null|undefined;

// Windows tints SVG masks with the system menu text color. Retain the native
// popup so keyboard navigation, shortcuts and edge placement still work.
export function menuRows(items:readonly Choice[]):MenuItem[]{
  const rows:MenuItem[]=[];
  let previous:string|undefined;
  for(const item of items){
    if(!item)continue;
    const {glyph,group,submenu,...command}=item;
    const children=submenu&&menuRows(submenu);
    if(children&&!children.length)continue;
    if(rows.length&&group!==previous)rows.push({type:"separator"});
    previous=group;
    if(glyph)command.icon=iconSource(glyph,"#000000");
    rows.push(children?{...command,submenu:children}:command);
  }
  return rows;
}

export function showMenu(items:readonly Choice[],at?:{x:number;y:number}){
  const rows=menuRows(items);
  if(rows.length)void Menu.popup(rows,at);
}
