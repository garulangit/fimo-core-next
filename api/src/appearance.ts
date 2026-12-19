import { BadRequestException, Body, Controller, Get, Header, Put, Req, UnauthorizedException } from '@nestjs/common';
import { sql } from 'drizzle-orm';
import { z } from 'zod';
import { authorize, type RequestContext } from './access';
import { db } from './db';

const appearance = z.object({
  style: z.enum(['classic', 'ux2', 'aurora']),
  background: z.enum(['mist', 'plain']),
}).strict();

@Controller('preferences/appearance')
export class AppearanceController {
  @Get()
  @Header('Cache-Control', 'private, no-store')
  async read(@Req() request: RequestContext) {
    const actor = await authorize(request, null);
    const [row] = (await db.execute(sql`SELECT ui_theme FROM staff WHERE id=${actor.id} AND active`)).rows;
    if (!row) throw new UnauthorizedException();
    return row.ui_theme;
  }

  @Put()
  async save(@Req() request: RequestContext, @Body() body: unknown) {
    const actor = await authorize(request, null, true);
    const selection = appearance.safeParse(body);
    if (!selection.success) throw new BadRequestException('Pilihan tampilan tidak valid.');
    return db.transaction(async tx => {
      const [row] = (await tx.execute(sql`
        UPDATE staff SET ui_theme=${JSON.stringify(selection.data)}::jsonb
        WHERE id=${actor.id} AND active RETURNING ui_theme
      `)).rows;
      if (!row) throw new UnauthorizedException();
      await tx.execute(sql`INSERT INTO auth_audit(actor_id,subject_id,action)
        VALUES(${actor.id},${actor.id},'appearance.save')`);
      return row.ui_theme;
    });
  }
}
