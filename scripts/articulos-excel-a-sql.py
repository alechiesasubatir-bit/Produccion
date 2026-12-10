"""Genera la migración de artículos (044) desde el Excel «Codigo y articulo.xlsx» del sistema de stock.

Uso: python -I scripts/articulos-excel-a-sql.py <ruta.xlsx> > supabase/migrations/<...>_produccion_articulos_excel.sql

Solo código y descripción: la presentación, el contenido y el producto base los deduce la base
(trigger de produccion.articulos, 042). `on conflict do nothing`: re-correrla no pisa lo editado a mano.
"""
import datetime
import sys

import openpyxl


def filas(ruta):
    wb = openpyxl.load_workbook(ruta, read_only=True, data_only=True)
    encabezado = False
    for codigo, descripcion, *_ in wb.worksheets[0].iter_rows(values_only=True):
        if not encabezado:
            encabezado = str(codigo).strip() == 'Cod. Articulo'
            continue
        if codigo is None or descripcion is None:
            continue
        cod = str(int(codigo)) if isinstance(codigo, (int, float)) else str(codigo).strip()
        desc = ' '.join(str(descripcion).split())
        if cod and desc:
            yield cod, desc


def sql(texto):
    return "'" + texto.replace("'", "''") + "'"


def main():
    datos = list(filas(sys.argv[1]))
    sys.stdout.reconfigure(encoding='utf-8', newline='\n')
    print('-- ProdControl · 044 — artículos del sistema de stock (Excel «Codigo y articulo.xlsx», '
          f'{len(datos)} artículos, generado {datetime.date.today().isoformat()} con scripts/articulos-excel-a-sql.py).')
    print('-- Presentación, contenido y producto base los deduce el trigger de produccion.articulos (042).')
    print('insert into produccion.articulos (codigo, descripcion) values')
    print(',\n'.join(f'  ({sql(c)}, {sql(d)})' for c, d in datos))
    print('on conflict (codigo) do nothing;')


if __name__ == '__main__':
    main()
