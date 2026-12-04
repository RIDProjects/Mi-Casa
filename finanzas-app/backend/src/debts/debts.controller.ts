import { Controller, Get, Post, Put, Delete, Body, Param, UseGuards, Request, Query, ParseFloatPipe, DefaultValuePipe } from '@nestjs/common';
import { ApiTags, ApiBearerAuth, ApiOperation } from '@nestjs/swagger';
import { DebtsService } from './debts.service';
import { requireHouseId } from '../common/utils/resolve-house-id';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { PermissionGuard } from '../common/guards/permission.guard';
import { RequirePermission } from '../common/decorators/require-permission.decorator';
import { CreateDebtDto } from './dto/create-debt.dto';
import { UpdateDebtDto } from './dto/update-debt.dto';
import { CreateDebtPaymentDto } from './dto/create-debt-payment.dto';

@ApiTags('Deudas')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard, PermissionGuard)
@Controller('debts')
export class DebtsController {
  constructor(private debtsService: DebtsService) {}

  @Get() @RequirePermission('debts', 'view') @ApiOperation({ summary: 'Listar todas las deudas' })
  findAll(@Request() req) {
    const houseId = requireHouseId(req.user);
    return this.debtsService.findAll(houseId);
  }

  @Get('summary') @RequirePermission('debts', 'view') @ApiOperation({ summary: 'Resumen de deudas' })
  getSummary(@Request() req) {
    const houseId = requireHouseId(req.user);
    return this.debtsService.getSummary(houseId);
  }

  @Get('offset') @RequirePermission('debts', 'view') @ApiOperation({ summary: 'Lo que te deben aplicado contra tus deudas por prioridad' })
  getOffset(@Request() req) {
    const houseId = requireHouseId(req.user);
    return this.debtsService.getOffset(houseId);
  }

  @Get('payoff') @RequirePermission('debts', 'view') @ApiOperation({ summary: 'Estrategias de pago de deudas' })
  getPayoffStrategies(
    @Request() req,
    @Query('extraPayment', new DefaultValuePipe(0), ParseFloatPipe) extraPayment: number,
  ) {
    const houseId = requireHouseId(req.user);
    return this.debtsService.getPayoffStrategies(houseId, extraPayment);
  }

  @Get(':id') @RequirePermission('debts', 'view')
  findOne(@Param('id') id: string, @Request() req) {
    const houseId = requireHouseId(req.user);
    return this.debtsService.findOne(id, houseId);
  }

  @Post() @RequirePermission('debts', 'create') @ApiOperation({ summary: 'Registrar deuda' })
  create(@Body() dto: CreateDebtDto, @Request() req) {
    const houseId = requireHouseId(req.user);
    return this.debtsService.create(dto, houseId);
  }

  @Put(':id') @RequirePermission('debts', 'edit')
  update(@Param('id') id: string, @Body() dto: UpdateDebtDto, @Request() req) {
    const houseId = requireHouseId(req.user);
    return this.debtsService.update(id, houseId, dto);
  }

  @Get(':id/payments') @RequirePermission('debts', 'view') @ApiOperation({ summary: 'Abonos de una deuda' })
  listPayments(@Param('id') id: string, @Request() req) {
    return this.debtsService.listPayments(id, requireHouseId(req.user));
  }

  @Post(':id/payments') @RequirePermission('debts', 'edit') @ApiOperation({ summary: 'Registrar un abono' })
  addPayment(@Param('id') id: string, @Body() dto: CreateDebtPaymentDto, @Request() req) {
    return this.debtsService.addPayment(id, requireHouseId(req.user), dto);
  }

  @Delete(':id/payments/:paymentId') @RequirePermission('debts', 'edit') @ApiOperation({ summary: 'Deshacer un abono' })
  removePayment(@Param('id') id: string, @Param('paymentId') paymentId: string, @Request() req) {
    return this.debtsService.removePayment(id, paymentId, requireHouseId(req.user));
  }

  @Delete(':id') @RequirePermission('debts', 'delete')
  remove(@Param('id') id: string, @Request() req) {
    const houseId = requireHouseId(req.user);
    return this.debtsService.remove(id, houseId);
  }
}
