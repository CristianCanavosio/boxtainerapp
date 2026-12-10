// Video del Líder de operaciones: stock, asignación, carpinterías y faltantes.
module.exports={
  usuario:'lider', titulo:'LÍDER DE OPERACIONES · Asignar y seguir',
  async guion(g){
    await g.decir('El líder de operaciones valida los materiales, asigna supervisor y fechas, y sigue cada proyecto hasta la entrega.');
    await g.decir('En Hoy aparecen primero los faltantes de material que avisaron los supervisores, y los proyectos que esperan asignación.',
      ()=>g.mostrar('#dash-content .card'));
    await g.decir('Abrimos un proyecto que espera asignación.',()=>g.abrirProyecto(g.P.asig));
    await g.decir('Revisá la nota de pedido. Si hay que corregirla, tocá Corregir nota: el cambio queda en el historial y ventas lo tiene que reconfirmar con el cliente.',
      ()=>g.mostrar('#det-content button[onclick*="editarNota"]'));
    await g.decir('Arriba tenés los cuatro pasos para asignar, en orden. Cada paso hecho queda con un tilde.',
      ()=>g.mostrar('#asig-pasos'));
    await g.decir('Paso uno: el stock. En Materiales del proyecto abrí la lista y marcá solo lo que está pedido o en falta.',async()=>{
      await g.mostrar('#mp-sec');
      await g.tocar('#mp-sec details.mp-sinval > summary',{espera:700});
      await g.tocar('#mp-sec details.mp-sinval .mp-f:nth-child(1) .mp-b:nth-child(2)',{espera:900});
    });
    await g.decir('Con el resto, tocá Hay stock de todos. Sin el stock validado no se puede asignar.',
      ()=>g.tocar('#mp-sec button[onclick^="todoHay"]',{espera:4000}));
    await g.decir('Paso dos: las órdenes de aberturas, muebles y aires salen solas al asignar, con lo que dice la nota.',
      ()=>g.mostrar('#as-stock-ped'));
    await g.decir('Paso tres: el supervisor ya viene elegido. Poné la fecha de entrega y, si es a medida, elegí la posición en planta.',async()=>{
      await g.mostrar('#as-sup');
      if(await g.page.locator('#as-pos-mapa [onclick^="elegirPosicion"]').count()) await g.tocar('#as-pos-mapa [onclick^="elegirPosicion"]',{espera:600});
      await g.valor('#as-ent',g.dia(20));
      await g.mostrar('#asig-pasos');
    });
    await g.decir('Paso cuatro: con todo en verde, tocá Asignar y comenzar, abajo.',
      ()=>g.tocar('#det-pie button[onclick^="asignar"]',{espera:1800}));
    await g.decir('Cuando un supervisor avisa que falta un material, conseguilo y marcalo Resuelto.',async()=>{
      await g.pestana('dashboard');
      await g.tocar('#dash-content .card:has-text("Faltantes") .fila-click',{espera:1000});
      await g.tocar('#det-content button[onclick^="resolverFaltante"]',{espera:1200});
    });
    await g.decir('En Avisos tenés los proyectos atrasados o desviados y las órdenes de trabajo con problemas.',async()=>{
      await g.cerrar();
      await g.pestana('alertas');
    });
  },
};
