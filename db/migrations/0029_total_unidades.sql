-- Total de unidades (UHs) do projeto, no cadastro dos empreendimentos Sousa
-- e dos concorrentes. Base do VSO bruto: vendas do mês ÷ total de unidades.
alter table empreendimentos add column if not exists total_unidades integer check (total_unidades is null or total_unidades > 0);
alter table concorrentes add column if not exists total_unidades integer check (total_unidades is null or total_unidades > 0);
